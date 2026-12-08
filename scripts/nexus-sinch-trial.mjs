import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { WebSocketServer } from "ws";
import { localPhoneVoice } from "./twilio-call-media.mjs";

const webhookPath = "/voice/sinch";
const relayPath = "/voice/sinch/relay/";
const phonePattern = /^\+[1-9]\d{7,14}$/;
const tagPattern = /^[a-f0-9]{48}$/;
const phone = (number) => ({ type: "PHONE", phone: { number } });
const hangup = (callName) => ({ command: "hangup", callName });
const bridge = { command: "bridgeCall", bridgeName: "nexus-bridge" };

function isTrialWebhook(value) {
  const url = typeof value === "string" && URL.parse(value);
  return url && url.protocol === "https:" && /^[a-z\d-]+\.trycloudflare\.com$/i.test(url.hostname) &&
    !url.username && !url.password && !url.port && !url.search && !url.hash && url.pathname === webhookPath;
}

export async function configureSinchWebhook({ project, service, token, url, signal }, fetcher = fetch) {
  const id = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  if (!id.test(project) || !id.test(service) || !isTrialWebhook(url))
    throw Error("The Voice service or temporary callback identifier is invalid.");
  const endpoint = `https://voice.api.sinch.com/v2/projects/${project}/services/${service}`;
  const headers = { Authorization: "Bearer " + token, "Content-Type": "application/json" };
  const get = async () => {
    const reply = await fetcher(endpoint, { headers, redirect: "error", signal });
    if (!reply.ok) throw Error(`Sinch could not read the Voice service (HTTP ${reply.status}).`);
    const data = await reply.json();
    if (data.serviceId?.toLowerCase() !== service.toLowerCase() || data.projectId?.toLowerCase() !== project.toLowerCase())
      throw Error("Sinch returned a different Voice service.");
    return data.callBehavior;
  };
  const behavior = await get();
  if (behavior?.type === "WEBHOOK" && behavior.webhook?.url === url) return "saved";
  const previous = behavior?.webhook;
  const canReplace = behavior?.type === "WEBHOOK" && isTrialWebhook(previous?.url) &&
    (!previous.fallbackUrl || previous.url === previous.fallbackUrl);
  if (behavior && behavior.type !== "NONE" && !canReplace) return "existing";
  const response = await fetcher(endpoint, {
    method: "PATCH", headers, redirect: "error", signal,
    body: JSON.stringify({ callBehavior: { type: "WEBHOOK", webhook: { url } } }),
  });
  if (!response.ok) throw Error(`Sinch could not save the webhook (HTTP ${response.status}).`);
  const saved = await get();
  if (saved?.type !== "WEBHOOK" || saved.webhook?.url !== url) throw Error("Sinch did not confirm the webhook URL.");
  return "saved";
}

export function createSinchTrial({ owner, number, origin, serviceKey, serviceSecret, model }, {
  voice = localPhoneVoice(model), clock = Date.now, acceptIncoming = () => true,
} = {}) {
  if (!phonePattern.test(owner) || !phonePattern.test(number) || owner === number)
    throw Error("Set two distinct international-format phone numbers.");
  const address = new URL(origin);
  if (address.protocol !== "https:" || address.origin !== origin)
    throw Error("Set an exact HTTPS origin for the Sinch callback.");
  if (!/^[\w-]{8,100}$/.test(serviceKey || "") || !/^[A-Za-z0-9+/]{20,128}={0,2}$/.test(serviceSecret || ""))
    throw Error("Set the Sinch service credentials.");
  const secret = Buffer.from(serviceSecret, "base64");
  if (secret.length < 16) throw Error("The Sinch service secret is invalid.");
  const socketOrigin = "wss://" + address.host;
  const pending = new Map();
  const inboundCalls = new Map();
  let session;
  let outboundHold = 0;

  function relayDial(tag, mainCall) {
    return {
      command: "dial", callName: "nexus-relay", dialTimeoutDurationSeconds: 20,
      to: { type: "VOICE_RELAY", voiceRelay: { endpoint: socketOrigin + relayPath + tag, ttsVoice: "Emma_3", sttLanguage: "en-US" } },
      events: { onAnswer: [bridge], onHangup: [hangup(mainCall)], onTimeout: [hangup(mainCall)] },
    };
  }

  function reserve(duration) {
    for (const [tag, expiry] of pending) if (expiry <= clock()) pending.delete(tag);
    if (session || pending.size) return;
    const tag = randomBytes(24).toString("hex");
    pending.set(tag, clock() + duration);
    return tag;
  }

  // This prepares a request body. It never contacts Sinch or places a call.
  function prepareOutbound() {
    if (outboundHold > clock()) throw Error("Wait for the previous outbound test window to end.");
    const tag = reserve(65_000);
    if (!tag) throw Error("A Sinch relay is active or pending.");
    outboundHold = clock() + 65_000;
    return { commands: [{
      command: "dial", callName: "owner-cell", from: phone(number), to: phone(owner),
      dialTimeoutDurationSeconds: 25, maxCallDurationSeconds: 120,
      events: { onAnswer: [bridge, relayDial(tag, "owner-cell")], onHangup: [hangup("nexus-relay")] },
    }] };
  }

  const server = createServer({ maxHeaderSize: 8192, headersTimeout: 5000, requestTimeout: 8000 }, async (req, res) => {
    if (req.url !== webhookPath) return res.writeHead(404).end();
    res.setHeader("X-Nexus-Sinch", "callback");
    if (req.method !== "POST") return res.writeHead(405).end();
    const timestamp = req.headers["x-timestamp"];
    const auth = Buffer.from(req.headers.authorization || "");
    const contentType = req.headers["content-type"] || "";
    if (!auth.toString().startsWith("service " + serviceKey + ":") || typeof timestamp !== "string" ||
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/.test(timestamp) ||
        !Number.isFinite(Date.parse(timestamp)) || Math.abs(clock() - Date.parse(timestamp)) > 120_000)
      return res.writeHead(403).end();
    if (!/^application\/json(?:;|$)/i.test(contentType)) return res.writeHead(415).end();
    let event;
    try {
      const parts = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 16_384) return res.writeHead(413).end();
        parts.push(chunk);
      }
      const raw = Buffer.concat(parts, bytes);
      const md5 = createHash("md5").update(raw).digest("base64");
      const canonical = ["POST", md5, contentType, "x-timestamp:" + timestamp, webhookPath].join("\n");
      const signature = createHmac("sha256", secret).update(canonical).digest("base64");
      const expected = Buffer.from("service " + serviceKey + ":" + signature);
      if (expected.length !== auth.length || !timingSafeEqual(expected, auth)) return res.writeHead(403).end();
      event = JSON.parse(raw.toString("utf8"));
    } catch {
      return res.writeHead(400).end();
    }
    if (event?.event !== "call.incoming") return res.writeHead(204).end();
    if (event.call?.from?.phone?.number !== owner || event.call?.to?.phone?.number !== number)
      return res.writeHead(403).end();
    const callId = event.call.callId;
    if (typeof callId !== "string" || !/^[\w-]{8,80}$/.test(callId)) return res.writeHead(400).end();
    for (const [id, call] of inboundCalls) if (call.until <= clock()) inboundCalls.delete(id);
    const prior = inboundCalls.get(callId);
    if (prior && !(pending.get(prior.tag) > clock())) return res.writeHead(204).end();
    if (!prior && inboundCalls.size >= 128) return res.writeHead(503).end();
    const tag = prior?.tag ?? reserve(35_000);
    if (!tag) return res.writeHead(409).end();
    if (!prior) {
      if (!acceptIncoming()) {
        pending.delete(tag);
        return res.writeHead(403).end();
      }
      inboundCalls.set(callId, { tag, until: clock() + 240_000 });
    }
    return res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify({
      callName: "owner-cell", commands: [{ command: "answer" }, bridge, relayDial(tag, "owner-cell")],
      events: { onHangup: [hangup("nexus-relay")] },
    }));
  });

  const relay = new WebSocketServer({ noServer: true, maxPayload: 8192, perMessageDeflate: false });
  server.on("upgrade", (req, socket, head) => {
    const tag = req.url?.startsWith(relayPath) ? req.url.slice(relayPath.length) : "";
    if (session || !tagPattern.test(tag) || !(pending.get(tag) > clock())) {
      socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      return;
    }
    pending.delete(tag);
    relay.handleUpgrade(req, socket, head, (ws) => {
      session = ws;
      relay.emit("connection", ws);
    });
  });
  relay.on("connection", (socket) => {
    const cancel = new AbortController();
    const deadline = setTimeout(() => socket.close(), 105_000);
    const send = (data) => { if (socket.readyState === 1) socket.send(JSON.stringify(data)); };
    const speak = (text) => send({ command: "text", text, isLast: true, isInterruptible: false });
    let connected = false;
    let inProgress = false;
    let turns = 0;
    let messages = [];
    socket.on("error", () => socket.terminate());
    socket.once("close", () => {
      clearTimeout(deadline);
      cancel.abort();
      session = undefined;
    });
    socket.on("message", async (raw, binary) => {
      let data;
      try { if (!binary) data = JSON.parse(raw.toString()); } catch { /* invalid relay frame */ }
      if (!data) { socket.close(1003); return; }
      if (data.command === "connect" && !connected) {
        connected = true;
        send({ command: "answer" });
        speak("This is Nexus. How can I help?");
        return;
      }
      if (!connected || inProgress || turns >= 6 || !["text", "prompt"].includes(data.command) ||
          typeof data.text !== "string" || !data.text.trim() || data.isLast === false) return;
      inProgress = true;
      turns++;
      try {
        const next = [...messages.slice(-8), { role: "user", content: data.text.trim().slice(0, 1000) }];
        const answer = await voice.answer(next, AbortSignal.any([cancel.signal, AbortSignal.timeout(10_000)]));
        if (!answer) throw Error("No model reply.");
        messages = [...next, { role: "assistant", content: answer }];
        speak(answer);
      } catch {
        speak("I couldn't answer just now. Please try again.");
      } finally {
        inProgress = false;
      }
    });
  });
  const closeRelay = () => { session?.terminate(); relay.close(); };
  server.on("close", closeRelay);
  return { server, prepareOutbound, closeRelay };
}
