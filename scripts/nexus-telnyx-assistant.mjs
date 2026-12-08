import { randomUUID, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { localPhoneVoice } from "./twilio-call-media.mjs";

export const assistantModel = "nexus-phone";
const verifiedPhone = /^\+[1-9]\d{7,14}$/;
const maxBytes = 32_768;

export function createTelnyxAssistantBridge({ secret, owner, model, voice = localPhoneVoice(model) }) {
  if (!/^[a-f0-9]{64}$/.test(secret) || !verifiedPhone.test(owner))
    throw Error("Provide a private bridge key and a verified cell number.");
  const expected = Buffer.from("Bearer " + secret);
  let generating = false;

  return createServer({ maxHeaderSize: 8192, requestTimeout: 8000, headersTimeout: 5000 }, async (req, res) => {
    const json = (status, body) => res.writeHead(status, {
      "Content-Type": "application/json", "Cache-Control": "no-store",
    }).end(JSON.stringify(body));
    const models = req.method === "GET" && req.url === "/v1/models";
    const chat = req.method === "POST" && req.url === "/v1/chat/completions";
    if (!models && !chat) return json(404, { error: { message: "Route unavailable." } });
    const provided = Buffer.from(req.headers.authorization || "");
    if (provided.length !== expected.length || !timingSafeEqual(provided, expected))
      return json(401, { error: { message: "Authentication required." } });
    if (models) return json(200, { object: "list", data: [{ object: "model", id: assistantModel, created: 0, owned_by: "nexus" }] });
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] || ""))
      return json(415, { error: { message: "Use JSON." } });

    let body;
    try {
      const parts = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > maxBytes) return json(413, { error: { message: "Request too large." } });
        parts.push(chunk);
      }
      body = JSON.parse(Buffer.concat(parts, size).toString("utf8"));
    } catch {
      return json(400, { error: { message: "Invalid JSON." } });
    }
    if (body?.model !== assistantModel || !Array.isArray(body.messages))
      return json(400, { error: { message: "Select nexus-phone and provide messages." } });

    const caller = body.extra_metadata?.telnyx_end_user_target;
    let answer;
    if (caller === undefined) {
      // Portal validation may omit call metadata. A static reply confirms transport without invoking Ollama.
      answer = "The Nexus connection is ready. Live conversation requires verified caller information.";
    } else if (caller !== owner) {
      return json(403, { error: { message: "Caller is not allowed." } });
    } else {
      const messages = body.messages.filter((message) => ["user", "assistant"].includes(message?.role) &&
        typeof message.content === "string")
        .slice(-8).map(({ role, content }) => ({ role, content: content.trim().slice(0, 1000) }));
      if (messages.at(-1)?.role !== "user" || !messages.at(-1).content)
        return json(400, { error: { message: "A user message is required." } });
      if (generating) return json(429, { error: { message: "Nexus is busy." } });
      const cancel = new AbortController();
      res.once("close", () => cancel.abort());
      generating = true;
      try {
        answer = await voice.answer(messages, AbortSignal.any([cancel.signal, AbortSignal.timeout(10_000)]));
        if (!answer) throw Error("No model reply.");
      } catch {
        return json(503, { error: { message: "The local Nexus model is unavailable." } });
      } finally {
        generating = false;
      }
    }

    const meta = { id: "chatcmpl-" + randomUUID(), created: Math.floor(Date.now() / 1000), model: assistantModel };
    if (body.stream !== true) return json(200, {
      ...meta, object: "chat.completion", choices: [{ index: 0, message: { role: "assistant", content: answer }, finish_reason: "stop" }],
    });
    res.writeHead(200, {
      "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-store", "X-Accel-Buffering": "no",
    });
    const event = (delta, reason) => "data: " + JSON.stringify({
      ...meta, object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason: reason }],
    }) + "\n\n";
    res.end(event({ role: "assistant", content: "" }, null) + event({ content: answer }, null) +
      event({}, "stop") + "data: [DONE]\n\n");
  });
}
