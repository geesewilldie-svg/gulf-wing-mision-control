import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID, scryptSync, sign } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { createTelnyxGateway, readTelnyxConfig } from "./nexus-telnyx.mjs";

test("signed Telnyx trial calls verify the owner and PIN before one local AI turn", async () => {
  const now = Date.now();
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const salt = Buffer.alloc(16, 1);
  const pin = "12345678";
  const config = readTelnyxConfig({
    TELNYX_API_KEY: "KEY_fixture_read_only_test",
    TELNYX_PUBLIC_KEY: publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("base64"),
    NEXUS_TELNYX_CONNECTION_ID: "1234567890123456789",
    NEXUS_PHONE_NUMBER: "+12025550111",
    NEXUS_PHONE_OWNER_NUMBER: "+12025550122",
    NEXUS_PHONE_PIN_VERIFIER: salt.toString("hex") + ":" + scryptSync(pin, salt, 32).toString("hex"),
    NEXUS_PHONE_LOCAL_MODEL: "fixture:model",
  });
  const commands = [];
  const answers = [];
  const errors = [];
  const gateway = createTelnyxGateway(config, {
    async fetcher(url, options) {
      assert.equal(new URL(url).origin, "https://api.telnyx.com");
      assert.equal(options.method, "POST");
      commands.push({ action: new URL(url).pathname.split("/").at(-1), fields: JSON.parse(options.body) });
      return new Response("{}", { status: 200 });
    },
    clock: () => now,
    voice: { async answer(messages) { answers.push(messages); return "Good morning from Nexus."; } },
    report: (error) => errors.push(error),
  });
  gateway.server.listen(0, "127.0.0.1");
  await once(gateway.server, "listening");
  const base = "http://127.0.0.1:" + gateway.server.address().port;
  const common = { call_control_id: "v3:carrier_fixture_call", connection_id: config.connection };
  const inbound = { ...common, from: config.owner, to: config.number, direction: "incoming" };
  const outbound = { ...common, call_control_id: "v3:carrier_fixture_outbound", from: config.number, to: config.owner };
  const timestamp = String(Math.floor(now / 1000));
  function webhook(type, payload, options = {}) {
    const time = options.timestamp ?? timestamp;
    const body = JSON.stringify({ data: { record_type: "event", event_type: type, payload, id: options.id ?? randomUUID() } });
    const signature = sign(null, Buffer.from(time + "|" + body), privateKey).toString("base64");
    return fetch(base + (options.path ?? "/voice/telnyx"), {
      method: "POST",
      body: options.tamper ? body + " " : body,
      headers: options.unsigned ? {} : { "telnyx-timestamp": time, "telnyx-signature-ed25519": signature },
    });
  }
  async function commandAt(index, expected) {
    for (let attempt = 0; !commands[index] && attempt < 30; attempt++) await wait(5);
    assert.equal(commands[index]?.action, expected);
    return commands[index].fields;
  }

  try {
    assert.equal((await webhook("call.initiated", inbound, { unsigned: true })).status, 403);
    assert.equal((await webhook("call.initiated", inbound, { tamper: true })).status, 403);
    assert.equal((await webhook("call.initiated", inbound, { timestamp: String(Number(timestamp) - 301) })).status, 403);
    assert.equal((await webhook("call.initiated", inbound, { path: "/nexus" })).status, 404);
    assert.equal((await webhook("call.initiated", { ...inbound, from: "+12025550100" })).status, 204);
    assert.equal((await webhook("call.answered", outbound)).status, 204);
    assert.equal(commands.length, 0);

    const answeredId = randomUUID();
    await webhook("call.initiated", inbound);
    await commandAt(0, "answer");
    await webhook("call.answered", inbound, { id: answeredId });
    const challenge = await commandAt(1, "gather_using_speak");
    assert.equal(challenge.maximum_digits, 8);
    await webhook("call.answered", inbound, { id: answeredId });
    await webhook("call.gather.ended", { ...inbound, client_state: "wrong", digits: pin });
    assert.equal(commands.length, 2);
    await webhook("call.gather.ended", { ...inbound, client_state: challenge.client_state, digits: pin });
    const greeting = await commandAt(2, "speak");
    const speech = { ...inbound, transcription_data: { is_final: true, transcript: "What can you do?" } };
    await webhook("call.transcription", speech);
    assert.equal(answers.length, 0);
    await webhook("call.speak.ended", { ...inbound, client_state: greeting.client_state, status: "completed" });
    await commandAt(3, "transcription_start");
    await webhook("call.transcription", speech);
    await commandAt(4, "transcription_stop");
    const reply = await commandAt(5, "speak");
    assert.match(reply.payload, /from Nexus/);
    await webhook("call.speak.ended", { ...inbound, client_state: reply.client_state, status: "completed" });
    await commandAt(6, "hangup");
    await webhook("call.hangup", inbound);
    assert.equal(answers.length, 1);

    await gateway.dialOwner();
    const dial = await commandAt(7, "calls");
    assert.equal(dial.to, config.owner);
    assert.equal(dial.from, config.number);
    await assert.rejects(gateway.dialOwner(), /already active or pending/);
    await webhook("call.answered", { ...outbound, client_state: "wrong" });
    assert.equal(commands.length, 8);
    await webhook("call.answered", { ...outbound, client_state: dial.client_state });
    const outboundPin = await commandAt(8, "gather_using_speak");
    await webhook("call.gather.ended", { ...outbound, client_state: outboundPin.client_state, digits: "87654321" });
    await commandAt(9, "hangup");
    assert.equal(answers.length, 1);
    assert.deepEqual(errors, []);
  } finally {
    gateway.server.closeAllConnections();
    await new Promise((resolve) => gateway.server.close(resolve));
  }
});
