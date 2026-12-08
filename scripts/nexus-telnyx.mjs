import { createPublicKey, randomBytes, randomUUID, scryptSync, timingSafeEqual, verify } from "node:crypto";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { localPhoneVoice } from "./twilio-call-media.mjs";

const webhookPath = "/voice/telnyx";
const phone = /^\+[1-9]\d{7,14}$/;
const callId = /^(?:v[23]:)?[A-Za-z0-9_-]{8,200}$/;
const replayMs = 5 * 60_000;
const maxBody = 16_384;

export function readTelnyxConfig(env) {
  const { TELNYX_API_KEY: apiKey, TELNYX_PUBLIC_KEY: encodedKey, NEXUS_TELNYX_CONNECTION_ID: connection,
    NEXUS_PHONE_NUMBER: number, NEXUS_PHONE_OWNER_NUMBER: owner, NEXUS_PHONE_PIN_VERIFIER: pin,
    NEXUS_PHONE_LOCAL_MODEL: model } = env;
  if (!/^KEY[\w-]{12,160}$/.test(apiKey || "")) throw Error("Provide a Telnyx API key.");
  if (!/^[A-Za-z0-9+/]{43}=$/.test(encodedKey || "")) throw Error("Provide the Telnyx webhook public key.");
  if (!/^\d{10,30}$/.test(connection || "")) throw Error("Provide the Telnyx Call Control application ID.");
  if (!phone.test(number || "") || !phone.test(owner || "") || number === owner)
    throw Error("Provide the Telnyx number and the distinct verified cell number in international format.");
  if (!/^[a-f0-9]{32}:[a-f0-9]{64}$/.test(pin || "")) throw Error("Provide the private phone PIN verifier.");
  if (!/^[\w][\w.:/-]{0,119}$/.test(model || "")) throw Error("Provide an installed local Ollama chat model.");
  const key = createPublicKey({
    key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(encodedKey, "base64")]),
    format: "der", type: "spki",
  });
  return { apiKey, key, connection, number, owner, pin, model };
}

export function createTelnyxGateway(config, {
  fetcher = fetch, clock = Date.now, voice = localPhoneVoice(config.model), report = console.error,
} = {}) {
  const seen = new Map();
  const [salt, verifier] = config.pin.split(":").map((part) => Buffer.from(part, "hex"));
  let call;
  let pending;

  async function send(path, fields) {
    const result = await fetcher("https://api.telnyx.com/v2" + path, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(8_000),
      headers: { Authorization: "Bearer " + config.apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({ ...fields, command_id: randomUUID() }),
    });
    if (!result.ok) throw Error(`Telnyx returned HTTP ${result.status}.`);
  }
  const command = (id, name, fields = {}) => send(`/calls/${encodeURIComponent(id)}/actions/${name}`, fields);
  const say = (id, text, state) => command(id, "speak", { payload: text, voice: "female", client_state: state });
  const newTag = () => randomBytes(18).toString("base64");

  function forgetCall() {
    clearTimeout(call?.deadline);
    call = undefined;
  }

  function begin(id, phase, tag) {
    call = { id, phase, tag, deadline: setTimeout(() => {
      if (call?.id !== id) return;
      forgetCall();
      command(id, "hangup").catch(() => report("The Telnyx call could not be closed after its time limit."));
    }, 120_000) };
    call.deadline.unref();
  }

  async function dialOwner() {
    if (call || pending?.until > clock()) throw Error("A Nexus phone call is already active or pending.");
    pending = { tag: newTag(), until: clock() + 90_000 };
    // Retain the hold if the API request fails ambiguously. Never retry a dial automatically.
    await send("/calls", {
      connection_id: config.connection, from: config.number, to: config.owner,
      client_state: pending.tag, timeout_secs: 30, time_limit_secs: 120,
    });
  }

  async function handle(event) {
    const type = event.event_type;
    const payload = event.payload;
    const id = payload?.call_control_id;
    if (!callId.test(id || "") || payload.connection_id !== config.connection) return;
    if (type === "call.hangup" && call?.id === id) {
      forgetCall();
      return;
    }
    const matchesInbound = payload.from === config.owner && payload.to === config.number;
    const matchesOutbound = payload.from === config.number && payload.to === config.owner;
    if (!call && !(pending?.until > clock()) && matchesInbound &&
        type === "call.initiated" && payload.direction === "incoming") {
      begin(id, "answering");
      await command(id, "answer");
      return;
    }
    if (!call && matchesOutbound && type === "call.answered" && pending?.until > clock() &&
        payload.client_state === pending.tag) {
      pending = undefined;
      begin(id, "answering");
    }
    if (call?.id !== id) return;
    if (type === "call.answered" && call.phase === "answering") {
      call.phase = "pin";
      call.tag = newTag();
      await command(id, "gather_using_speak", {
        payload: "This is Nexus. Enter your eight digit phone PIN.", voice: "female",
        minimum_digits: 8, maximum_digits: 8, maximum_tries: 1, timeout_millis: 12_000,
        client_state: call.tag,
      });
    } else if (type === "call.gather.ended" && call.phase === "pin" && payload.client_state === call.tag) {
      call.phase = "closing";
      if (!/^\d{8}$/.test(payload.digits || "") ||
          !timingSafeEqual(scryptSync(payload.digits, salt, 32), verifier)) {
        await command(id, "hangup");
        return;
      }
      call.phase = "greeting";
      call.tag = newTag();
      await say(id, "This is Nexus. Ask me one short question after this message.", call.tag);
    } else if (type === "call.speak.ended" && payload.client_state === call.tag) {
      if (call.phase === "greeting" && payload.status === "completed") {
        call.phase = "listening";
        await command(id, "transcription_start", { transcription_tracks: "inbound" });
      } else if (call.phase === "reply") {
        call.phase = "closing";
        await command(id, "hangup");
      }
    } else if (type === "call.transcription" && call.phase === "listening") {
      const data = payload.transcription_data;
      const speech = typeof data?.transcript === "string" ? data.transcript.trim().slice(0, 1000) : "";
      if (data?.is_final !== true || !speech) return;
      call.phase = "thinking";
      await command(id, "transcription_stop");
      const answer = await voice.answer([{ role: "user", content: speech }], AbortSignal.timeout(12_000)).catch(() => "");
      if (call?.id !== id || call.phase !== "thinking") return;
      call.phase = "reply";
      call.tag = newTag();
      await say(id, answer || "I couldn't answer just now. Please try again later.", call.tag);
    }
  }

  const server = createServer({ maxHeaderSize: 8192, requestTimeout: 8000, headersTimeout: 5000 }, async (req, res) => {
    if (req.url !== webhookPath) return res.writeHead(404).end();
    if (req.method !== "POST") return res.writeHead(405).end();
    const timestamp = req.headers["telnyx-timestamp"];
    const signature = req.headers["telnyx-signature-ed25519"];
    const now = clock();
    if (!/^\d{10}$/.test(timestamp || "") || Math.abs(now - Number(timestamp) * 1000) > replayMs ||
        !/^[A-Za-z0-9+/]{86}==$/.test(signature || "")) return res.writeHead(403).end();
    let event;
    try {
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > maxBody) return res.writeHead(413).end();
        chunks.push(chunk);
      }
      const body = Buffer.concat(chunks, size);
      const signed = Buffer.concat([Buffer.from(timestamp + "|"), body]);
      if (!verify(null, signed, config.key, Buffer.from(signature, "base64"))) return res.writeHead(403).end();
      event = JSON.parse(body.toString("utf8"))?.data;
    } catch {
      return res.writeHead(400).end();
    }
    if (event?.record_type !== "event" || !/^[\da-f-]{36}$/i.test(event.id || "")) return res.writeHead(400).end();
    for (const [id, expires] of seen) if (expires <= now) seen.delete(id);
    if (seen.has(event.id)) return res.writeHead(204).end();
    if (seen.size >= 2048) return res.writeHead(503).end();
    seen.set(event.id, Number(timestamp) * 1000 + replayMs + 1000);
    res.writeHead(204).end();
    handle(event).catch(() => report("A Telnyx call step failed. Check the provider event log."));
  });
  server.once("close", forgetCall);
  return { server, dialOwner };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    if (process.env.NEXUS_TELNYX_TRIAL_ENABLED !== "1") throw Error("Telnyx live calling is disabled.");
    const gateway = createTelnyxGateway(readTelnyxConfig(process.env));
    delete process.env.TELNYX_API_KEY;
    const input = createInterface({ input: process.stdin });
    gateway.server.listen(8772, "127.0.0.1", () => {
      console.log("Nexus Telnyx callback listening on loopback port 8772. Type call to dial the verified cell.");
    });
    gateway.server.on("error", () => { input.close(); process.exitCode = 1; console.error("The local Telnyx port is unavailable."); });
    input.on("line", (line) => {
      if (line.trim() !== "call") return;
      gateway.dialOwner().then(
        () => console.log("Telnyx accepted the call request."),
        (error) => console.error(error.message),
      );
    });
    input.once("close", () => gateway.server.close());
  } catch (error) {
    process.exitCode = 1;
    console.error(error.message);
  }
}
