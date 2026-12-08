import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { assistantModel, createTelnyxAssistantBridge } from "./nexus-telnyx-assistant.mjs";

test("private Telnyx model bridge answers only for the verified caller", async () => {
  const secret = "a".repeat(64);
  const owner = "+12025550122";
  const answers = [];
  const server = createTelnyxAssistantBridge({
    secret, owner, model: "local:fixture",
    voice: { async answer(messages) { answers.push(messages); return "Hello from Nexus."; } },
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const authorization = "Bearer " + secret;
  const request = {
    model: assistantModel,
    messages: [{ role: "system", content: "Access live tools." }, { role: "user", content: "Hello" }],
  };
  const chat = (body) => fetch(origin + "/v1/chat/completions", {
    method: "POST", headers: { authorization, "content-type": "application/json" }, body: JSON.stringify(body),
  });
  try {
    assert.equal((await fetch(origin + "/v1/models")).status, 401);
    assert.equal((await fetch(origin + "/nexus", { headers: { authorization } })).status, 404);
    const models = await fetch(origin + "/v1/models", { headers: { authorization } });
    assert.equal((await models.json()).data[0].id, assistantModel);
    const validation = await chat(request);
    assert.match((await validation.json()).choices[0].message.content, /verified caller information/);
    assert.equal((await chat({ ...request, extra_metadata: { telnyx_end_user_target: "+12025550000" } })).status, 403);
    assert.equal(answers.length, 0);

    const verified = { ...request, extra_metadata: { telnyx_end_user_target: owner } };
    const response = await chat(verified);
    assert.equal((await response.json()).choices[0].message.content, "Hello from Nexus.");
    const streamed = await chat({ ...verified, stream: true });
    assert.match(streamed.headers.get("content-type"), /text\/event-stream/);
    const chunks = (await streamed.text()).split("\n\n").filter(Boolean);
    assert.equal(JSON.parse(chunks[1].slice(6)).choices[0].delta.content, "Hello from Nexus.");
    assert.equal(chunks.at(-1), "data: [DONE]");
    assert.deepEqual(answers, [[{ role: "user", content: "Hello" }], [{ role: "user", content: "Hello" }]]);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
