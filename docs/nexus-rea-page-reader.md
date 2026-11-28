# Bounded page-body reader prerequisite

`lib/server/rea-page-body.ts` is an internal stream reader for the next controlled page-inspection phase. It is used by the separate controlled page-source action described in `nexus-rea-target-page.md`; no REA tool is enabled. The HTTPS header action still sends HEAD only. Integration must supply a freshly DNS-pinned, TLS/peer-verified response and enforce its own overall request deadline and admission controls.

The reader accepts only status 200, identity/no content encoding, and text/html or text/plain with absent or UTF-8 charset. It refuses other media/charset parameters conservatively. Both declared and actual content are capped at 256 KiB. It requires a complete response, agreement with any declared content length and strictly valid UTF-8. Partial results are never returned. A five-second body deadline and caller cancellation destroy the stream; cleanup also destroys the stream on success or refusal.

Returned HTML remains inert source text. This module does not parse/render markup, execute scripts, follow links, load subresources, decompress bytes, request URLs, persist content or invoke models. Untrusted source must never be inserted as HTML or treated as instructions in later integrations. The application buffer is bounded; a peer may still transmit unsolicited network bytes.

Tests use owned in-memory byte streams, including split UTF-8, the exact byte boundary, streamed overflow, malformed encoding, incomplete responses, cancellation and a stalled-stream deadline. These do not establish live public GET or native Windows acceptance. Next work is the single-request pinned GET integration and safe evidence presentation before browser/REA execution.
