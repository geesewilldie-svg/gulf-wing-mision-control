import assert from "node:assert/strict";
import { test } from "node:test";
import { once } from "node:events";
import { createHmac, scryptSync } from "node:crypto";
import { WebSocket } from "ws";
import { createPhoneGateway } from "./nexus-twilio.mjs";
import { createTwilioCallControl, readPhoneConfig } from "./twilio-call-control.mjs";

const secret = "a".repeat(32);
const account = "AC" + "b".repeat(32);
const callA = "CA" + "c".repeat(32);
const callB = "CA" + "d".repeat(32);
const stream = "MZ" + "e".repeat(32);
const owner = "+12025550123";
const number = "+12025550124";
const pin = "74621309";
const salt = Buffer.alloc(16, 17);
const publicOrigin = "https://phone.nexus.example";
const config = {
  origin: publicOrigin, auth: secret, account, owner, number,
  pin: salt.toString("hex") + ":" + scryptSync(pin, salt, 32).toString("hex"),
  operator: "1".repeat(64), model: "test",
};

function sign(url, fields = {}) {
  return createHmac("sha1", secret)
    .update(url + Object.keys(fields).sort().map(k => k + fields[k]).join(""))
    .digest("base64");
}

test("phone service refuses to start until explicitly configured", () => {
  assert.throws(() => readPhoneConfig({}), /disabled/);
  assert.throws(() => readPhoneConfig({
    NEXUS_PHONE_ENABLED: "1", NEXUS_PHONE_PUBLIC_ORIGIN: "http://localhost",
  }), /HTTPS/);
});

test("phone configuration errors identify the field without including its value", () => {
  const env = {
    NEXUS_PHONE_ENABLED: "1", NEXUS_PHONE_PUBLIC_ORIGIN: publicOrigin,
    TWILIO_ACCOUNT_SID: account, TWILIO_AUTH_TOKEN: secret,
    NEXUS_PHONE_OWNER_NUMBER: owner, NEXUS_PHONE_NUMBER: number,
    NEXUS_PHONE_PIN_VERIFIER: config.pin, NEXUS_PHONE_OPERATOR_KEY: config.operator,
    NEXUS_PHONE_LOCAL_MODEL: config.model,
  };
  assert.equal(readPhoneConfig(env).owner, owner);
  assert.throws(() => readPhoneConfig({ ...env, NEXUS_PHONE_NUMBER: "invalid" }),
    /^Error: Enter the Twilio trial number in international format\.$/);
  assert.throws(() => readPhoneConfig({ ...env, NEXUS_PHONE_OWNER_NUMBER: number }),
    /^Error: The Twilio trial number and your verified cell must be different\.$/);
});

test("trial calls use PIN-protected Gather and Say, with no streaming or repeated model turn", async () => {
  let answers = 0;
  const control = createTwilioCallControl({ ...config, mode: "twilio-trial" }, {
    fetcher: async () => assert.fail("Trial mode must not send a custom outbound request"),
    trialAnswer: async (messages) => {
      answers++;
      assert.equal(messages.at(-1).content, "Help & information");
      return "I can help <safely> & briefly.";
    },
  });
  const incoming = { AccountSid: account, CallSid: callA, From: owner, To: number };
  const signed = async (path, fields) => {
    const response = await control.webhook(new Request(publicOrigin + path, {
      method: "POST", headers: { "x-twilio-signature": sign(publicOrigin + path, fields) },
      body: new URLSearchParams(fields),
    }));
    return response.text();
  };
  const speech = { ...incoming, SpeechResult: "Help & information" };
  await assert.rejects(control.dial(), /sample instructions/);
  const forgedTurn = "/voice/turn?turn=" + "4".repeat(48);
  assert.match(await signed(forgedTurn, speech), /<Hangup/);
  assert.match(await signed("/voice/incoming", incoming), /input="dtmf"/);
  assert.match(await signed(forgedTurn, speech), /<Hangup/);
  const greeting = await signed("/voice/pin", { ...incoming, Digits: pin });
  assert.match(greeting, /<Gather input="speech"/);
  assert.doesNotMatch(greeting, /<Stream|<Connect/);
  const action = greeting.match(/action="([^\"]+)"/)[1];
  const [first, retry] = await Promise.all([signed(action, speech), signed(action, speech)]);
  assert.match(first, /I can help &lt;safely&gt; &amp; briefly\./);
  assert.equal(first, retry);
  assert.equal(answers, 1);
  assert.match(await signed(action, { ...speech, SpeechResult: "A different request" }), /<Hangup/);
  assert.equal(control.authenticatedUpgrade("/voice/media/", sign(publicOrigin + "/voice/media/")), false);

  const consoleCall = { AccountSid: account, CallSid: callB, From: number, To: owner };
  assert.match(await signed("/voice/console-trial", incoming), /<Hangup/);
  assert.match(await signed("/voice/console-trial?unexpected=1", consoleCall), /<Hangup/);
  assert.match(await signed("/voice/console-trial", consoleCall), /<Gather input="dtmf"/);
  assert.match(await signed("/voice/pin", { ...consoleCall, Digits: pin }), /<Gather input="speech"/);
});

test("simulated carrier supports owner-only outbound and authenticated callback audio", { timeout: 15_000 }, async (t) => {
  let dialed;
  let turns = 0;
  const { callbacks, operator, media } = createPhoneGateway(config, {
    providerFetch: async (url, options) => {
      assert.equal(url, `https://api.twilio.com/2010-04-01/Accounts/${account}/Calls.json`);
      assert.equal(options.redirect, "error");
      dialed = Object.fromEntries(options.body);
      return Response.json({ sid: callB });
    },
    voice: {
      async speak() { return Buffer.alloc(160, 0xff); },
      async transcribe(samples) {
        assert.ok(samples.length >= 1600);
        turns++;
        return "Synthetic caller question";
      },
      async answer(messages) {
        assert.equal(messages.at(-1).content, "Synthetic caller question");
        return "Synthetic reply";
      },
    },
  });
  t.after(() => {
    for (const ws of media.clients) ws.terminate();
    media.close();
    return Promise.all([callbacks, operator].map(server => new Promise(resolve => server.close(resolve))));
  });
  for (const server of [callbacks, operator]) {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
  }
  const gateway = `http://127.0.0.1:${callbacks.address().port}`;
  const localOperator = `http://127.0.0.1:${operator.address().port}`;
  const signed = (path, fields, signature = sign(publicOrigin + path, fields)) => fetch(gateway + path, {
    method: "POST", headers: { "x-twilio-signature": signature }, body: new URLSearchParams(fields),
  });
  const incoming = { AccountSid: account, CallSid: callA, From: owner, To: number };
  const outgoing = { AccountSid: account, CallSid: callB, From: number, To: owner };
  const dial = (authorized) => fetch(localOperator + "/dial", {
    method: "POST", headers: authorized ? { Authorization: "Bearer " + config.operator } : {},
  });
  assert.equal((await dial(false)).status, 403);
  assert.equal(dialed, undefined);
  assert.equal((await dial(true)).status, 202);
  assert.equal(dialed.To, owner);
  assert.equal(dialed.From, number);
  assert.equal((await dial(true)).status, 503);

  const answer = new URL(dialed.Url);
  assert.match(await (await signed(answer.pathname + answer.search, outgoing)).text(), /<Gather/);
  assert.match(await (await signed("/voice/pin", { ...outgoing, Digits: pin })).text(), /<Connect>/);
  assert.equal((await signed("/voice/incoming", incoming, "forged")).status, 403);
  assert.match(await (await signed("/voice/incoming", { ...incoming, From: "+12025550199" })).text(), /<Hangup/);
  assert.match(await (await signed("/voice/incoming", incoming)).text(), /<Gather/);
  assert.match(await (await signed("/voice/pin", { ...incoming, Digits: "11111111" })).text(), /<Gather/);
  const accepted = await (await signed("/voice/pin", { ...incoming, Digits: pin })).text();
  const grant = accepted.match(/name="grant" value="([\da-f]{48})"/)[1];
  assert.match(await (await signed("/voice/pin", { ...incoming, Digits: pin })).text(), /<Hangup/);
  const ws = new WebSocket(gateway.replace(/^http/, "ws") + "/voice/media/", {
    headers: { "x-twilio-signature": sign(publicOrigin + "/voice/media/") },
  });
  await once(ws, "open");
  const send = (value) => ws.send(JSON.stringify(value));
  const nextMark = () => new Promise(resolve => {
    const onMessage = (raw) => {
      const item = JSON.parse(raw.toString());
      if (item.event === "mark") {
        ws.off("message", onMessage);
        resolve(item.mark);
      }
    };
    ws.on("message", onMessage);
  });
  const greeting = nextMark();
  const start = {
    accountSid: account, callSid: callA, streamSid: stream, customParameters: { grant },
    mediaFormat: { encoding: "audio/x-mulaw", sampleRate: 8000, channels: 1 },
  };
  send({ event: "start", start });
  send({ event: "mark", streamSid: stream, mark: await greeting });
  const reply = nextMark();
  for (const byte of [0x81, 0x81, 0xff, 0xff, 0xff]) {
    send({ event: "media", streamSid: stream, media: {
      track: "inbound", payload: Buffer.alloc(1920, byte).toString("base64"),
    } });
  }
  await reply;
  assert.equal(turns, 1);
  const closed = once(ws, "close");
  send({ event: "stop", streamSid: stream });
  assert.equal((await closed)[0], 1000);
  const replay = new WebSocket(gateway.replace(/^http/, "ws") + "/voice/media/", {
    headers: { "x-twilio-signature": sign(publicOrigin + "/voice/media/") },
  });
  await once(replay, "open");
  const rejected = once(replay, "close");
  replay.send(JSON.stringify({ event: "start", start }));
  assert.equal((await rejected)[0], 1008);
});
