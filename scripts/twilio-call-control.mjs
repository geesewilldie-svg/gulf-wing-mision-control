import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const callId = /^CA[\da-f]{32}$/i;
const accountId = /^AC[\da-f]{32}$/i;
const phoneNumber = /^\+[1-9]\d{7,14}$/;
const nonceText = /^[a-f0-9]{48}$/;
const limit = 8_192;
const pinWindow = 120_000;
const ttl = 300_000;
const escapeXml = (text) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
  .replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const text = (code, body) => new Response(body, { status: code, headers: { "Cache-Control": "no-store" } });
const xml = (body) => new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`, {
  headers: { "Content-Type": "text/xml; charset=utf-8", "Cache-Control": "no-store" },
});
const hangup = () => xml("<Hangup/>");
const nonce = () => randomBytes(24).toString("hex");

export function sameSecret(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function readPhoneConfig(env) {
  if (env.NEXUS_PHONE_ENABLED !== "1")
    throw Error("Nexus phone service is disabled.");
  const origin = URL.parse(env.NEXUS_PHONE_PUBLIC_ORIGIN || "");
  if (origin?.protocol !== "https:" || origin.origin !== env.NEXUS_PHONE_PUBLIC_ORIGIN)
    throw Error("Set an exact HTTPS origin for the dedicated phone service.");
  const config = {
    origin: origin.origin,
    account: env.TWILIO_ACCOUNT_SID,
    auth: env.TWILIO_AUTH_TOKEN,
    owner: env.NEXUS_PHONE_OWNER_NUMBER,
    number: env.NEXUS_PHONE_NUMBER,
    pin: env.NEXUS_PHONE_PIN_VERIFIER,
    operator: env.NEXUS_PHONE_OPERATOR_KEY,
    model: env.NEXUS_PHONE_LOCAL_MODEL,
    mode: env.NEXUS_PHONE_MODE || "media-stream",
  };
  if (!accountId.test(config.account || "")) throw Error("The Twilio Account SID is invalid.");
  if (!/^[\da-f]{32}$/i.test(config.auth || "")) throw Error("The Twilio Auth Token is invalid.");
  if (!phoneNumber.test(config.number || "")) throw Error("Enter the Twilio trial number in international format.");
  if (!phoneNumber.test(config.owner || "")) throw Error("Enter the verified cell number in international format.");
  if (config.owner === config.number) throw Error("The Twilio trial number and your verified cell must be different.");
  if (!/^[\da-f]{32}:[\da-f]{64}$/i.test(config.pin || "")) throw Error("The trial PIN verifier is invalid.");
  if (!/^[\da-f]{64}$/i.test(config.operator || "")) throw Error("The local operator key is invalid.");
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,119}$/.test(config.model || "")) throw Error("The local Ollama model name is invalid.");
  if (!["media-stream", "twilio-trial"].includes(config.mode)) throw Error("The phone service mode is invalid.");
  return config;
}

// The URL is the configured public URL, never a caller-supplied forwarding header.
// Duplicate form keys are refused instead of attempting to canonicalize ambiguous fields.
function signature(auth, url, fields = new URLSearchParams()) {
  const values = [...fields].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return createHmac("sha1", auth).update(url + values.map(([k, v]) => k + v).join("")).digest("base64");
}

export function createTwilioCallControl(config, { fetcher = fetch, clock = Date.now, trialAnswer } = {}) {
  const calls = new Map();
  let outbound;
  let failedPins = [];
  const [salt, key] = config.pin.split(":");
  const pinKey = Buffer.from(key, "hex");
  const prune = () => {
    for (const [sid, state] of calls) if (state.expiry <= clock()) calls.delete(sid);
    if (outbound && outbound.expiry <= clock()) outbound = undefined;
    failedPins = failedPins.filter((time) => time > clock() - 900_000);
  };

  function challenge(path) {
    return xml(`<Gather input="dtmf" numDigits="8" timeout="8" method="POST" action="${path}"><Say>This is Nexus. Enter your eight digit phone PIN.</Say></Gather><Hangup/>`);
  }

  function trialPrompt(state, reply) {
    state.turn = nonce();
    const path = "/voice/turn?turn=" + state.turn;
    return `<Gather input="speech" speechTimeout="auto" timeout="5" actionOnEmptyResult="true" method="POST" action="${path}"><Say>${escapeXml(reply)}</Say></Gather><Hangup/>`;
  }

  async function trialTurn(state, turn, speech) {
    if (state.previous?.turn === turn)
      return state.previous.speech === speech ? xml(await state.previous.body) : hangup();
    if (!nonceText.test(turn || "") || turn !== state.turn) return hangup();
    if (state.turns === 8) return hangup();
    state.turns++;
    state.turn = undefined;
    const body = (async () => {
      if (!speech) return trialPrompt(state, "I didn't hear that. Please try again.");
      const messages = [...state.history.slice(-6), { role: "user", content: speech }];
      const reply = await trialAnswer(messages, AbortSignal.timeout(3_500)).catch(() => "");
      if (!reply) return trialPrompt(state, "I couldn't answer just now. Please try again.");
      state.history = [...messages, { role: "assistant", content: reply }];
      return trialPrompt(state, reply);
    })();
    state.previous = { turn, speech, body };
    return xml(await body);
  }

  async function webhook(request) {
    const url = new URL(request.url);
    const path = url.pathname + url.search;
    if (!["/voice/incoming", "/voice/answer", "/voice/console-trial", "/voice/pin", "/voice/turn"].includes(url.pathname))
      return text(404, "Not found");
    if (request.method !== "POST") return text(405, "Method not allowed");
    if (!/^application\/x-www-form-urlencoded(?:\s*;|$)/i.test(request.headers.get("content-type") || ""))
      return text(415, "Unsupported content type");
    const raw = await request.text();
    if (Buffer.byteLength(raw) > limit) return text(413, "Request too large");
    const fields = new URLSearchParams(raw);
    if (new Set(fields.keys()).size !== [...fields].length ||
        !sameSecret(request.headers.get("x-twilio-signature"), signature(config.auth, config.origin + path, fields)) ||
        fields.get("AccountSid") !== config.account)
      return text(403, "Rejected");
    const id = fields.get("CallSid");
    if (!callId.test(id || "")) return hangup();
    prune();
    let state = calls.get(id);
    const incoming = fields.get("From") === config.owner && fields.get("To") === config.number;
    const outgoing = fields.get("From") === config.number && fields.get("To") === config.owner;
    if (url.pathname === "/voice/turn") {
      if (!state || state.phase !== "trial" || typeof trialAnswer !== "function" ||
          (state.outgoing ? !outgoing : !incoming) || [...url.searchParams].length !== 1)
        return hangup();
      return trialTurn(state, url.searchParams.get("turn"), (fields.get("SpeechResult") || "").trim().slice(0, 1000));
    }
    if (url.pathname === "/voice/pin") {
      if (url.search || !state || state.phase !== "pin" ||
          (state.outgoing ? !outgoing : !incoming) ||
          state.attempts >= 3 || failedPins.length >= 12)
        return hangup();
      state.attempts++;
      const digits = fields.get("Digits") || "";
      const correct = /^\d{8}$/.test(digits) &&
        timingSafeEqual(pinKey, scryptSync(digits, Buffer.from(salt, "hex"), 32));
      if (!correct) {
        failedPins.push(clock());
        return state.attempts < 3 && failedPins.length < 12 ? challenge("/voice/pin") : hangup();
      }
      state.expiry = clock() + ttl;
      if (config.mode === "twilio-trial") {
        if (typeof trialAnswer !== "function") return hangup();
        state.phase = "trial";
        state.history = [];
        state.turns = 0;
        return xml(trialPrompt(state, "This is Nexus using the trial phone voice. How can I help?"));
      }
      state.phase = "stream";
      state.grant = nonce();
      const media = escapeXml("wss://" + new URL(config.origin).host + "/voice/media/");
      return xml(`<Connect><Stream url="${media}"><Parameter name="grant" value="${state.grant}"/></Stream></Connect><Hangup/>`);
    }
    if (url.pathname === "/voice/incoming") {
      if (url.search || !incoming) return hangup();
    } else if (url.pathname === "/voice/console-trial") {
      // This callback accepts a call started manually in Twilio Console. It does
      // not issue a Twilio REST request or bypass the trial dial-command guard.
      if (config.mode !== "twilio-trial" || url.search || !outgoing) return hangup();
    } else {
      const attempt = url.searchParams.get("attempt");
      if (!outgoing || !nonceText.test(attempt || "") || [...url.searchParams].length !== 1 ||
          outbound?.nonce !== attempt || (outbound.sid && outbound.sid !== id))
        return hangup();
      outbound.sid = id;
    }
    if (state) return state.phase === "pin" ? challenge("/voice/pin") : hangup();
    if (calls.size >= 16) return hangup();
    state = { phase: "pin", outgoing, attempts: 0, expiry: clock() + pinWindow };
    calls.set(id, state);
    return challenge("/voice/pin");
  }

  async function dial() {
    if (config.mode === "twilio-trial")
      throw Error("Twilio trial outbound calls only accept Twilio's sample instructions.");
    prune();
    if (outbound) throw Error("An outbound call is pending. Wait before trying again.");
    outbound = { nonce: nonce(), expiry: clock() + pinWindow, sid: null };
    const attempt = outbound;
    const response = await fetcher(
      "https://api.twilio.com/2010-04-01/Accounts/" + config.account + "/Calls.json",
      {
        method: "POST",
        headers: { Authorization: "Basic " + Buffer.from(config.account + ":" + config.auth).toString("base64") },
        body: new URLSearchParams({
          To: config.owner, From: config.number,
          Url: config.origin + "/voice/answer?attempt=" + attempt.nonce,
          Method: "POST", Timeout: "25", TimeLimit: "180",
        }),
        redirect: "error", signal: AbortSignal.timeout(10_000),
      },
    );
    // A timeout or invalid response is ambiguous. Keep the attempt reserved and
    // never redial automatically. A signed answer can still arrive meanwhile.
    if (!response.ok) throw Error("Twilio did not confirm the call request.");
    const result = await response.json();
    if (!callId.test(result.sid || "") || (attempt.sid && attempt.sid !== result.sid))
      throw Error("Twilio returned an unexpected call identity.");
    attempt.sid = result.sid;
  }

  function authenticatedUpgrade(url, signed) {
    if (config.mode === "twilio-trial" || url !== "/voice/media/") return false;
    const https = config.origin + url;
    return [https, https.replace(/^https:/, "wss:")].some(
      (publicUrl) => sameSecret(signed, signature(config.auth, publicUrl)),
    );
  }
  function claimStream(start) {
    prune();
    const state = calls.get(start?.callSid);
    if (!state || state.phase !== "stream" || start.accountSid !== config.account ||
        !sameSecret(start.customParameters?.grant, state.grant))
      return false;
    state.phase = "claimed";
    state.grant = undefined;
    return true;
  }
  return { webhook, dial, authenticatedUpgrade, claimStream };
}
