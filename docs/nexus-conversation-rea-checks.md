# Conversational REA prerequisite and protocol checks

In Auto/Local mode, Nexus accepts three distinct explicit commands:

- **Check REA prerequisites** reads Nexus's Node runtime and the fixed managed package metadata. It does not execute REA, install anything, attach a browser or inspect a website.
- **Run REA owned browser test** explicitly opens a fresh temporary headless browser on the fixed Nexus-owned loopback test page, performs one restricted inspection, checks evidence/cleanup and retains a small diagnostic receipt. It accepts no site target or personal profile.
- **Test REA protocol** explicitly invokes the existing short-lived pinned REA process check for initialize/catalog exchange and clean shutdown. It does not call an inspection tool, attach a browser, contact a model or enable general website inspection.

The commands accept no caller target, URL, process path, CLI flags or appended instructions. Malformed continuations receive local help. Controller/same-origin/local-mode gates apply before each action; external-sharing/public-query flags do not start inference or research. Knowledge-only, Compare and hosted modes reject. No owner memory, file excerpts or conversation history is passed into the protocol process. No command changes the saved model, provider grants or execution policy.

Prerequisite results retain the existing runtime-compatible/package-state distinctions and `adapterReady: false`. Finding expected package metadata does not prove integrity, executable readiness or browser support. Signal cancellation is checked before and after the bounded metadata observation; it does not add an OS-level deadline to filesystem reads.

Protocol execution retains the existing pinned package/source integrity, runtime compatibility, single-process admission, fixed isolated environment, bounded stdio exchange, exact permitted tool identities, cancellation/cleanup and clean-shutdown acceptance. The protocol-command wrapper passes only the request signal and never supplies the optional owned-inspection argument. Missing or incompatible setup fails with no automatic install, retry, browser fallback or success claim. A valid returned catalog remains a dated observation, not general tool/browser permission. This phase adds no durable protocol-test receipt; use the separately recorded owned-browser diagnostic history for its own run outcomes.

The returned prerequisite/protocol/owned-browser observation is displayed directly inside the assistant using the existing controls, without an automatic duplicate request. Buttons for a new protocol check or owned-browser self-test remain separate explicit actions, as does saved history review. Recent history and prior memory/task mutator references are cleared. No protocol result becomes an implicit execution target. Cancelling a started process can leave cleanup finishing or unconfirmed according to the existing adapter contract.

Validation covers exact/help grammar; zero execution for metadata/help; one explicit protocol invocation with only the signal; cancellation before invocation; controller/origin/mode gates; local metadata reads and unsupported-setup refusal through the compiled API; returned-result reuse; and populated desktop/phone layout. The existing protocol suite runs an owned stdio MCP fixture to validate framing, catalog identities, clean shutdown, bounded failure and cancellation. These fixtures do not establish successful current pinned-package execution or native Windows/browser readiness. See [REA prerequisite contract](nexus-rea-preflight.md) and [protocol contract](nexus-rea-protocol.md).


## Explicit owned browser self-test

**Run REA owned browser test** is an execution request, separate from metadata/history reads and initialize/catalog-only protocol checking. It reuses the existing fixed fixture adapter with only the request signal. The adapter owns the temporary browser profile, local page/endpoint and restricted inspection argument; user URLs, CDP endpoints, personal tabs, accounts, custom tool methods and runtime options are never accepted by the command. Runtime compatibility, pinned package/protocol identity, single active test, fixture evidence matching and cleanup acceptance retain their existing contracts.

Only a completed verified run returns a session result. The conversation projection includes run ID, receipt-save state, evidence ID, capture completeness and the fixed notice, excluding raw page/tool contents and target details. A saved receipt and accepted session result remain separate: pending/unconfirmed metadata does not trigger a test rerun. The short spoken reply reports completion/save status and limitations, clears old history/mutator references and never treats the run as a general site-inspection grant. The result renders directly with no second automatic test; manual controls remain explicit.

Existing cancellation/failure receipts and cleanup uncertainty remain unchanged. No new exactly-once guarantee is added; repeating the explicit command can run another test. Unsupported runtime/package setup rejects without automatic installation. Native browser/REA readiness must be checked on the actual host; mocked successful dispatch/UI coverage does not establish pinned live execution in this cloud.


## Retain the current session result

A completed owned-browser result now offers **Download this REA diagnostic** in both Connections and the assistant, including when its receipt state is pending/unconfirmed. The fixed `nexus-rea-session-result.json` file is a browser-managed copy of session metadata, not a saved private-store receipt or history repair. Exporting neither launches a test nor sends a request. It does not turn pending metadata into a saved outcome.

The version-one export includes run ID, original receipt state, evidence ID/completeness and, when supplied by the adapter, start/finish times, recorded REA/Node versions and evidence hash. Missing legacy fields are explicitly null; the application does not invent provenance. A separate export timestamp records when the browser prepared the copy. The fixed interpretation notice distinguishes historical session evidence from current readiness, independent authentication or a general-site grant. Raw page/tool content, target endpoints, profiles/accounts, unknown fields and server-supplied notice text are excluded by explicit projection.

The downloaded copy remains after the visible result is cleared, whereas a new check or navigation can clear the session control. The browser chooses its destination. Nexus does not register/index the file, write a new receipt or import it automatically; later selected-folder indexing/import remains separate. The export is not a restore/import format or authorization token. Browser download completion itself is not independently verified; a preparation failure leaves the displayed result available without an automatic retry.

Validation covers pending-receipt exports without another tool request, fixed filename/schema, retained run identity/state, unknown legacy fields and raw/target/notice exclusion. Existing owned-browser and history preservation contracts remain unchanged.
