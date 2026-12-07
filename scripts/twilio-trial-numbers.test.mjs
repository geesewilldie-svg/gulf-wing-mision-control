import assert from "node:assert/strict";
import { test } from "node:test";
import { discoverTrialNumbers } from "./twilio-trial-numbers.mjs";

const sid = "AC" + "a".repeat(32);
const token = "b".repeat(32);
const number = "+12025550114";
const owner = "+12025550116";

test("discovers only an unambiguous voice number and verified recipient on an active trial", async () => {
  const seen = [];
  const fetcher = async (raw, options) => {
    const url = new URL(raw);
    assert.equal(url.origin, "https://api.twilio.com");
    assert.equal(options.redirect, "error");
    assert.ok(options.headers.Authorization.startsWith("Basic "));
    seen.push(url.pathname);
    if (url.pathname.endsWith(sid + ".json")) return Response.json({ sid, type: "Trial", status: "active" });
    if (url.pathname.endsWith("/IncomingPhoneNumbers.json"))
      return Response.json({ incoming_phone_numbers: [{ phone_number: number, capabilities: { voice: true } }] });
    return Response.json({ outgoing_caller_ids: [{ phone_number: owner }] });
  };
  assert.deepEqual(await discoverTrialNumbers(sid, token, fetcher), { number, owner });
  assert.equal(seen.length, 3);
});

test("refuses a paid or rejected account and leaves ambiguous numbers to the operator", async () => {
  await assert.rejects(discoverTrialNumbers(sid, token, async () =>
    Response.json({ sid, type: "Full", status: "active" })), /remains off/);
  await assert.rejects(discoverTrialNumbers(sid, token, async () =>
    new Response(null, {status:401})), /rejected/);
  assert.deepEqual(await discoverTrialNumbers(sid, token, async (url) => {
    if (url.endsWith(sid + ".json")) return Response.json({ sid, type: "Trial", status: "active" });
    if (url.includes("IncomingPhoneNumbers")) return Response.json({
      next_page_uri: "/another-page",
      incoming_phone_numbers: [{ phone_number: number, capabilities: { voice: true } }],
    });
    return Response.json({ outgoing_caller_ids: [{ phone_number: owner }, { phone_number: number }] });
  }), { number:null, owner:null });
});
