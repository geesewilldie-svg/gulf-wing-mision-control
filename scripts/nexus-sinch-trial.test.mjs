import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import WebSocket from "ws";
import { configureSinchWebhook, createSinchTrial } from "./nexus-sinch-trial.mjs";

test("Sinch setup only writes the selected service and preserves other call routing", async () => {
  const project = "11111111-1111-1111-1111-111111111111";
  const service = "22222222-2222-2222-2222-222222222222";
  const url = "https://nexus-fixture.trycloudflare.com/voice/sinch";
  const token = "fixture-access-token";
  const calls = [];
  let callBehavior = { type: "STATIC", static: { commands: [{ command: "answer" }] } };
  const stub = async (endpoint, options) => {
    assert.equal(endpoint, `https://voice.api.sinch.com/v2/projects/${project}/services/${service}`);
    assert.equal(options.headers.Authorization, "Bearer " + token);
    assert.equal(options.redirect, "error");
    calls.push(options.method ?? "GET");
    if (options.method === "PATCH") {
      callBehavior = JSON.parse(options.body).callBehavior;
      assert.deepEqual(callBehavior, { type: "WEBHOOK", webhook: { url } });
    }
    return Response.json({ projectId: project, serviceId: service, callBehavior });
  };
  const request = { project, service, token, url };
  assert.equal(await configureSinchWebhook(request, stub), "existing");
  callBehavior = { type: "WEBHOOK", webhook: { url: "https://other.trycloudflare.com/voice/sinch", fallbackUrl: "https://outside.example.com/" } };
  assert.equal(await configureSinchWebhook(request, stub), "existing");
  assert.deepEqual(calls.splice(0), ["GET", "GET"]);
  callBehavior = { type: "NONE" };
  assert.equal(await configureSinchWebhook(request, stub), "saved");
  assert.deepEqual(calls.splice(0), ["GET", "PATCH", "GET"]);
  assert.equal(await configureSinchWebhook(request, stub), "saved");
  assert.deepEqual(calls, ["GET"]);
});

test("Sinch trial routing verifies callbacks and passes only owner calls to Nexus", async () => {
  const owner = "+12025550122";
  const number = "+12025550111";
  const serviceKey = "fixture-service";
  const key = Buffer.alloc(32, 1);
  const now = Date.now();
  const timestamp = new Date(now).toISOString();
  const path = "/voice/sinch";
  const questions = [];
  let armed = false;
  const { server, prepareOutbound } = createSinchTrial({
    owner, number, serviceKey, serviceSecret: key.toString("base64"), origin: "https://sinch-fixture.example.org", model: "fixture",
  }, {
    clock: () => now,
    acceptIncoming: () => armed,
    voice: { async answer(messages) { questions.push(messages); return "Hello from Nexus."; } },
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const loopback = "127.0.0.1:" + server.address().port;
  const incoming = { event: "call.incoming", call: {
    callId: "01fixture-inbound", from: { phone: { number: owner } }, to: { phone: { number } },
  } };
  let socket;
  async function webhook(event, { time = timestamp, unsigned = false, tampered = false } = {}) {
    const body = JSON.stringify(event);
    const md5 = createHash("md5").update(body).digest("base64");
    const signature = createHmac("sha256", key)
      .update(["POST", md5, "application/json", "x-timestamp:" + time, path].join("\n")).digest("base64");
    const headers = { "content-type": "application/json", "x-timestamp": time };
    if (!unsigned) headers.authorization = `service ${serviceKey}:${signature}`;
    return fetch("http://" + loopback + path, { method: "POST", headers, body: tampered ? body + " " : body });
  }
  const websocket = (url) => new WebSocket("ws://" + loopback + new URL(url).pathname);
  try {
    assert.equal((await webhook(incoming, { unsigned: true })).status, 403);
    assert.equal((await webhook(incoming, { tampered: true })).status, 403);
    assert.equal((await webhook(incoming, { time: new Date(now - 121_000).toISOString() })).status, 403);
    assert.equal((await webhook({ ...incoming, call: { ...incoming.call, from: { phone: { number: "+12025550199" } } } })).status, 403);
    assert.equal((await fetch("http://" + loopback + "/nexus")).status, 404);
    assert.equal((await webhook(incoming)).status, 403);
    armed = true;
    const accepted = await webhook(incoming);
    assert.equal(accepted.status, 200);
    const route = await accepted.json();
    const uri = route.commands[2].to.voiceRelay.endpoint;
    assert.equal(new URL(uri).origin, "wss://sinch-fixture.example.org");
    assert.equal((await (await webhook(incoming)).json()).commands[2].to.voiceRelay.endpoint, uri);
    socket = websocket(uri);
    await once(socket, "open");
    const heard = [];
    const greeting = new Promise((resolve) => socket.on("message", (data) => {
      heard.push(JSON.parse(data.toString()));
      if (heard.length === 2) resolve();
    }));
    socket.send(JSON.stringify({ command: "connect" }));
    await greeting;
    const reply = once(socket, "message");
    socket.send(JSON.stringify({ command: "prompt", text: "Hi Nexus" }));
    await reply;
    assert.deepEqual(heard.map((message) => message.command), ["answer", "text", "text"]);
    assert.equal(heard.at(-1).text, "Hello from Nexus.");
    assert.deepEqual(questions, [[{ role: "user", content: "Hi Nexus" }]]);
    assert.equal((await webhook(incoming)).status, 204);
    const reused = websocket(uri);
    await assert.rejects(once(reused, "open"), /403/);
    const closed = once(socket, "close");
    socket.close();
    await closed;
    let outbound;
    for (let attempt = 0; attempt < 20 && !outbound; attempt++) {
      try { outbound = prepareOutbound().commands[0]; }
      catch (error) {
        // Windows can notify the client before the server sees the same socket close.
        if (error.message !== "A Sinch relay is active or pending.") throw error;
        await wait(10);
      }
    }
    assert.ok(outbound, "Server released the call after the relay closed");
    assert.equal(outbound.from.phone.number, number);
    assert.equal(outbound.to.phone.number, owner);
    assert.equal(outbound.events.onAnswer[1].to.type, "VOICE_RELAY");
    assert.throws(prepareOutbound, /previous outbound test window/);
  } finally {
    socket?.terminate();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
