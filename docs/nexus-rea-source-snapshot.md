# Inert source-snapshot renderer prerequisite

`reaSourceSnapshot` is an internal prerequisite for a future isolated offline REA inspection. It is not exposed by a UI/API or passed to the current owned-browser diagnostic yet. It accepts already-captured UTF-8 HTML/plain text under the existing 256 KiB source limit, without requesting a URL or consulting owner memory.

HTML parsing uses the pinned inert parse5 parser. A narrow structural allowlist preserves text, paragraphs/headings/lists/basic tables and emphasis; all attributes are discarded. Links become their text labels. Head, scripts/styles/templates, frames/embedded/vector/math content, forms/controls and media/canvas/noscript subtrees are omitted. Other tags flatten into escaped text/allowed descendants. No original source URLs, CSS or event attributes are copied into markup. Text controls/bidi overrides are removed. Plain text is escaped inside a pre element.

The returned fragment is capped at 128 KiB including reserved closing tags, with 20,000 visited nodes and depth 64 limits. Truncated output is labelled in returned metadata and retained elements are closed. The fragment is a lossy representation of source structure, not the original page or a security analysis. Hidden/CSS-dependent content can differ from rendered visibility, and links/forms/media/style behavior is deliberately absent. Source strings remain untrusted text and must not be treated as instructions by later tools/models.

A future integration must still wrap the fragment in the owned fixed identity/CSP document, preserve request gating and cleanup, and distinguish offline sanitized-source inspection from live website inspection. The helper alone grants no browser/REA authority and is not a general sanitizer for arbitrary application sinks. It creates no source persistence or receipt.

Validation includes malicious attributes/resources/scripts, escaped plaintext, output/depth limits and balanced closing tags. Actual Chromium displays the generated fragment with zero requests and no executable/resource/form/frame elements; no script marker runs. This does not establish native Windows or full REA snapshot acceptance.
