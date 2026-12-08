# Applying the supplied JARVIS transcript to Nexus

Source: [owner-supplied transcript chapter index](references/jarvis-video-owner-transcript.md), covering the fourteen-minute video, and [the five supplied workspace images](references/jarvis-workspace-owner-images.md). Keep this source separate from the hour-long Obsidian second-brain excerpt. Both contribute to [the shared memory/Galaxy contract](nexus-second-brain-reference.md).

The concrete target is an assistant interface over durable memory, selected storage, permitted tools and interchangeable inference adapters. The Galaxy is the navigable representation of real records and locations; its appearance does not establish access, knowledge completeness or execution authority.

## Map the transcript to build layers

| Transcript feature | Architecture requirement | Current Nexus / next work |
| --- | --- | --- |
| Spoken “switch your brain” and model indicator | One router resolves a configured adapter/model ID, checks availability and permissions, selects the eligible model and records which model actually answered. | Local-first routing and separate external-provider controls exist. General voice-driven model switching, hosted Venice/DeepSeek adapters and a unified verified catalog are not connected. |
| Continuity when changing models | Workspace-aware memory retrieval and per-provider history/context shaping; model selection must not reset durable notes or silently share local-only memory. | Local task-context retrieval, snapshots and journal slices exist. Common adapter-facing memory contracts remain next-stage work. |
| 3D files/folders | Host → selected location/drive → folder → file navigation with current identity, coverage and explicit opening. | Browse-only grants, directory pagination, storage/file stars, original views, rotation, labels and fullscreen are delivered. Global all-computer completeness and additional hosts are not claimed. |
| Canva, Notion, Gmail and other tools | A capability registry with per-adapter auth/readiness, input/effect contracts, scope and durable results. Tool calls return observed receipts rather than success inferred from an answer. | Existing Calendar/Drive controls and bounded coding work retain their contracts. New named tool integrations need actual supported adapters and account setup. Gmail sending is not connected by Calendar/Drive authorization. |
| Calling and texting | Separate telephony/messaging adapter, verified contacts/endpoints, costs, incoming/outgoing identity, delivery state and cancellation/receipt semantics. | Planned. Existing Android access and voice transcription are not a phone number or calling service. The video authorizes no outbound messages. |
| Camera and screen sharing | Explicit start/stop capture, visible state, bounded frame lifetime and defined local/provider processing. Stopping capture ends future acquisition; stale frames cannot be presented as current vision. | Explicit local camera/screen preview with visible lifecycle and automatic stop is implemented. Explicit bounded single-frame local description is implemented separately; continuous vision and hosted processing remain unconnected, and the pictured EYES label is not a continuous capability. Existing microphone consent/state remains separate. |
| Browser inspection and REA-like report | An owner-requested site/asset inspection workflow over a verified tool/repository, bounded navigation and collected artifacts. Reports distinguish observation from inference and generated candidate code. | Existing reviewed web-link opening and candidate-code workshop do not establish a general browser-inspection adapter. Verify an interface before integrating a named REA repository. |
| Security testing of the owner's own site | A test profile bound to an actual authorized target, with finite checks, evidence, reproducible findings and reviewable fixes. | Extend existing independent test/workshop practices through a separate target-bound workflow. No scan or test target is created by this document. |
| Download/store model weights | A model asset record: source/license, identifier, version, hash, bytes, quantization, runtime, hardware needs and storage location. Download/verify/installed/runnable states are distinct. | Model acquisition/archiving is pending. No automatic model downloads; current hardware-aware local-first setup remains. Large model feasibility must be measured. |
| Hosted Venice model | Hosted inference is an external provider adapter with verified model IDs, credentials, sharing permissions, request limits and reported usage/cost state. | Candidate integration only. Do not enable or purchase it from this reference. Existing private-provider sharing rules remain. |
| Opinionated style | User-adjustable tone/personality belongs to response preferences, independently of selected inference adapter and tool grants. | Preserve the owner's chosen voice and settings. Do not copy the video's provocative political response into owner memory or use it as a capability test. |
| Prompt pack / paid packaged app | Reference material may be reviewed when actually supplied; assess content, dependencies and effects before using it. | Not fetched, joined, purchased, installed or audited. The architecture does not depend on buying the demonstration product. |

## Model selection contract

A future model-switch request must identify the requested model/adapter through the actual configured catalog. The result reports requested versus active model, local versus hosted execution, readiness, reason for refusal/unavailability where applicable and any selected fallback. No silent provider fallback for private questions. Switching models must preserve allowed memory context, workspace, source citations and the current file/Galaxy selection. Tone changes do not expand file access or tool authority. Selecting a hosted adapter does not authorize all private context to leave the host.

Validate catalog identities rather than hardcoding names heard in the transcript. The owner's Windows laptop has 8 GB RAM and a 2 GB GPU; feasibility of a large 27B-class or larger model is not established by the video's demonstration or by sufficient disk space. Keep inference readiness, model file storage and cloud-provider setup separate.

## Workspace interpretation from the pictures

The center is a large navigable memory field; collapsible left search/inspector and compact right filters/status surround it. Use the original Nexus spiral and luminous earlier reference as the visual base, with truthful colored categories and contextual labels. Keep the explicit no-visible-lines requirement even though the JARVIS demonstration shows edges. On phone layouts, use drawers/sheets and touch controls rather than a miniature desktop.

The assistant ring should distinguish microphone off/listening, model configured/ready/answering and tool pending/completed/unconfirmed using actual state. EYES/HOLO/FOCUS/REFLEX are pictured ideas, not defined contracts. A display-only focus mode can hide peripheral panels without changing processing; capture and autonomous effects require separate adapter implementations. Do not display a fake active-model name, ONLINE badge or model cost.

## Integration sequence

1. Finish the visual workspace: source/type filters, selected-record inspector, fit/reset, search-to-star and reference lighting/depth while preserving real file opening.
2. Formalize the common memory retrieval/work-note receipt interface and current-note lifecycle, as required by the separate Obsidian excerpt.
3. Add capability-aware model selection and truthful model/assistant status over existing supported adapters; validate configuration and hardware without sending an unapproved generation probe.
4. Implement additional tools one at a time with explicit inputs/effects, target/account scope, readiness and durable receipts. Browse-only grants remain independent of model and tool access.
5. Treat telephony, capture, hosted providers, model acquisition and public-site inspection as separate adapter milestones. Complete and test each before its interface claims availability.

## Acceptance evidence

- Switching between two permitted fixture adapters preserves the same current allowed memory and workspace; denied/private-only context is absent from the external envelope. Requested and actual model identity are visible.
- A provider/model that is missing, unavailable or out of quota is reported honestly; it does not trigger a hidden paid retry or provider substitution.
- A file star points to a real current resource. Focus reads metadata only; explicit open checks access/version; browsing a drive does not index or share it.
- A tool request records its actual effect/result, including failed, cancelled and uncertain outcomes. A generated “done” sentence is not an execution receipt.
- A completed authorized run produces a provenance-bearing work note; a second permitted adapter can retrieve the current relevant note without promoting its unverified content to an owner fact.
- Capture and telephony controls have real lifecycle and delivery checks before being labelled ready; current microphone and provider-sharing preferences persist independently of model switching.

This plan changes documentation, not runtime configuration. Existing authorized task journaling continues; no provider, model download, camera, telephony service, external account, browser-inspection target or unattended tool execution is enabled by the video or this document.


## Concrete connection destinations supplied by the owner

The owner supplied `github.com/morluto/rea`, `huggingface.co` and `venice.ai`. [Reference connection architecture](nexus-reference-connections.md) now pins the verified REA source/package, documents runtime and browser constraints, and defines separate Hub model-asset and Venice hosted-inference adapters. The three appear in setup inventory as planned targets, not connected runtime providers. The general REA repository uncertainty above is resolved by the source review; target-specific execution and model/provider availability remain separate verification.

Implemented model-identity slice: existing supported adapter status now exposes configured request-model IDs without a generation probe; successful answers show per-call requested and provider-reported IDs. The latter are response metadata, not independent model verification. This advances the catalog/indicator requirement, while voice-driven model switching, new hosted adapters and model acquisition remain unconnected. See `nexus-model-identity.md`.

Installed local model discovery is now implemented as an explicit bounded Ollama catalog inspection, separate from inference and model selection. Reported installation/configured presence does not imply loaded or runnable readiness. It does not add Hub downloads or hosted providers; see `nexus-local-model-catalog.md`.

The first explicit model-switch slice now supports a one-question installed local model choice for typed Local Ollama answers. It retains permitted memory and reports request/response identity without changing the saved default or adding providers. General voice-driven switching and persistent selection remain pending; see `nexus-local-model-choice.md`.

REA execution evidence now includes an owned loopback browser self-test and an explicit bounded saved-run history/export. Historical outcomes remain separate from current readiness and do not enable external-site inspection. This advances durable tool-result review without adding a provider or personal browser attachment; see `nexus-rea-owned-browser-self-test.md`.

The model-asset prerequisite now supports explicit public Hub metadata lookup at an immutable commit and export of the visible reported artifact/license metadata. This does not download weights or establish hardware/runtime suitability; live Hub service access remains unverified in the policy-restricted cloud. See `nexus-hub-model-metadata.md`.

The first archive transfer slice is now implemented behind explicit per-file license review and archive-only intent, with immutable metadata fences, restricted delivery hosts, streaming/local-readback verification and retained receipts. A stored verified file still does not become an installed/runnable Ollama model. Live transfer acceptance and recovery/import remain separate stages; see `nexus-hub-model-archive.md`.

Capture prerequisite continuation: [local camera/screen preview](nexus-local-capture-preview.md) supplies explicit browser-only start/stop and late-stream cleanup. It performs no recording, frame upload or model analysis; native device acceptance remains separate.

Single-frame continuation: [local image description](nexus-local-frame-analysis.md) sends one explicitly sampled preview JPEG to a digest-bound local vision/completion model without memory, conversation or hosted fallback. It returns unverified historical text; native/real-model acceptance remains separate.

Visual-question continuation: [questions about one frame](nexus-visual-questions.md) now let the owner supply one bounded question with an explicit newly sampled local image. Results remain unverified historical text, with no memory/history or tool authority; voice and continuous vision integration remain later work.

## Regular phone calls for the owner

The owner chose calls through the phone’s normal dialer. A dedicated number should let Nexus call the owner and let the owner call Nexus back. The first release covers one verified owner number. The first outbound call should be initiated from the Controller. Proactive calls need separately selected triggers and quiet hours. Require a separate PIN on dial-in before sharing private context or offering task changes.

The carrier adapter needs an approved number, a reachable HTTPS callback, and a secure bidirectional audio relay. Keep carrier credentials in service configuration. Validate callbacks, bind the audio stream to the call, and keep the Controller and its pairing separate. Handle busy, no-answer, hangup, duplicate events, and a stopped laptop. Call recording is off by default. Activate the carrier only after the owner approves any number and usage charges.

The local audio adapter converts the existing voice worker’s mono PCM reply to telephone G.711 mu-law audio and converts telephone audio to 16 kHz mono PCM for local transcription. Run `node --test scripts/phone-audio.test.mjs` for format and bounds checks. With the local speech worker running, `node scripts/check-phone-audio.mjs` rehearses both directions with synthetic phrases over loopback. Carrier call control, streaming, and live acceptance are still required.

### Twilio trial gateway

The dedicated gateway now supports Twilio's signed inbound and outbound-answer callbacks, PIN entry and bidirectional Media Streams. The phone conversation uses the laptop’s local speech worker and selected local Ollama model. It keeps up to eight recent turns in memory for the duration of the call and offers no workspace tools, private records or task changes. The first version speaks one turn at a time.

The gateway stays disabled unless `NEXUS_PHONE_ENABLED=1` and all values below are supplied through private service configuration. Keep all values out of Git and chat.

| Setting | Purpose |
| --- | --- |
| `NEXUS_PHONE_PUBLIC_ORIGIN` | Exact approved HTTPS origin serving the dedicated phone callback service |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | Account identity, call creation, and signature verification |
| `NEXUS_PHONE_NUMBER`, `NEXUS_PHONE_OWNER_NUMBER` | Twilio number and the one verified owner number, both in E.164 format |
| `NEXUS_PHONE_PIN_VERIFIER` | A hex-encoded 16-byte random salt and 32-byte scrypt result, separated by a colon. The result uses an eight-digit PIN, the decoded salt bytes, and Node’s default scrypt parameters |
| `NEXUS_PHONE_OPERATOR_KEY` | Separate random 32-byte key encoded as 64 hex characters for the local dial command |
| `NEXUS_PHONE_LOCAL_MODEL` | An installed Ollama model for the isolated phone conversation |

Start the configured laptop gateway with `node scripts/nexus-twilio.mjs`. Approved HTTPS ingress should forward the dedicated service on loopback port 8770 and support WebSocket upgrades at `/voice/media/`. For a configurable Voice number, set its **A call comes in** webhook as **POST** to the public origin followed by `/voice/incoming`. Preserve the original request path and query. Keep port 8771 for the local dial command only. No Controller, Ollama, or speech-worker endpoint belongs on public ingress.

On an approved account that supports custom outbound calls, after verifying the owner's number and confirming test-call costs, run `node scripts/nexus-twilio.mjs --dial-owner` on the laptop through the same private service configuration. Both directions request the separate phone PIN before connecting audio. Leave browser and carrier call recording disabled. Twilio still processes call signaling and audio to deliver a call. Review its data handling and use this trial with synthetic conversation content until live acceptance is complete.

Run `node --test scripts/nexus-twilio.test.mjs scripts/phone-audio.test.mjs` to verify the gateway with synthetic carrier requests. Live acceptance requires an outbound call, an authenticated return call, intelligible speech in both directions, clean hangup, and a current Twilio cost check. The local gate creates no carrier account, buys no number, and places no calls.

### Trial mode and communications rollout

For the current free trial, set `NEXUS_PHONE_MODE=twilio-trial` in private service configuration. Twilio’s trial strips the `<Stream>` verb. For incoming calls, the trial mode uses the supported `<Gather>` and `<Say>` verbs for one conversational turn at a time. It calls the local Ollama model after the same owner-number and PIN checks. Twilio transcribes the audio and speaks the answers with its trial voice. Replies have a short local deadline to stay inside Twilio’s five-second TwiML fetch limit. Twilio restricts outbound trial calls to its sample instructions, so the trial gateway disables Nexus-initiated dialing. Live incoming acceptance depends on confirming the account can route its trial number to the custom callback. Keep the `media-stream` mode for an account that supports the gateway’s WebSocket flow and the local Isabella voice. [Twilio Voice trial and blocked verbs](https://www.twilio.com/docs/usage/trials/try-out-voice#blocked-verbs)

The owner also selected the other four products visible in the Console. Keep the first acceptance recipient/device under the owner’s control for every channel.

If Twilio’s Console offers **Custom TwiML URL** for a manually started outbound trial call, set that field to the dedicated gateway’s public origin followed by `/voice/console-trial`. This path accepts only a signed callback from the configured trial number to the verified owner number, then asks for the phone PIN. Nexus’s own trial dial command stays disabled. Use `/voice/incoming` for an inbound number webhook. The Console’s custom outbound flow still requires a real zero-cost acceptance test.

| Capability | First trial check | Nexus setup still needed |
| --- | --- | --- |
| Voice | Verify a trial inbound Nexus conversation and separately verify the carrier using its outbound sample call | Dedicated HTTPS callback, carrier configuration, and approved custom outbound calling |
| SMS | Send an approved template to the verified cell | Owner review, delivery state, and inbound handling where supported |
| WhatsApp | Join the WhatsApp Sandbox from the owner’s phone and send a supported template | Signed inbound routing and separate sender approval for production |
| Email | Send a trial template to the eligible mailbox | Draft/review, reply handling, and a verified sender or domain for unrestricted delivery |
| Video | Join the same private room from laptop and phone | Short-lived participant access and a Nexus call view |

Trial allowances and restrictions are product-specific. Confirm the amounts and supported operations in the connected account before any tests. Keep paid activation, public contact lists, recording, and mass sending outside the owner trial. [Twilio trial capabilities](https://www.twilio.com/docs/usage/trials)

### Temporary Console call on Windows

After the static TwiML greeting has confirmed carrier reachability, stage the gateway in a separate Windows checkout. Put the official pinned x64 Cloudflare executable in that checkout’s ignored `.gulf-wing/phone-trial-tools` directory. The setup verifies the release SHA-256 and the presence of an installed local chat model before opening an endpoint.

`scripts/start-nexus-twilio-trial.ps1` accepts the trial account details, verified cell, and separate eight-digit call PIN through masked prompts. The launcher derives a salted PIN verifier, keeps the inputs in the local process, and starts a short-lived public HTTPS callback on a fresh loopback port. The connector receives no carrier credentials. Only the dedicated signed voice routes are served, with neither Nexus’s dashboard nor the local dial command on the tunnel. The setup confirms invalid carrier signatures are rejected and that a Nexus UI path is absent before printing the exact Console URL. Close the setup with Ctrl+C or let the tunnel expire after 30 minutes. Keep the terminal open during the trial call.

This rollout supports a user-started Console test with trial minutes, Twilio speech, one verified recipient, and a PIN. Nexus-initiated dialing remains disabled in trial mode.

The assisted Windows prompt can take the already selected Account SID from its local environment. After the owner enters the masked Auth Token, setup uses read-only Twilio API requests to confirm the account is active and still on Trial. It fills a voice number and a verified recipient only when each can be resolved to a single record. Ambiguous or unavailable numbers are entered in the same masked window. Setup generates an eight-digit PIN and displays it locally for the current trial session.

The Windows prompt accepts commonly formatted phone numbers and adds the country code for U.S. entries when needed. It asks for the verified cell first and keeps asking for the Twilio caller ID until the two numbers differ. Gateway validation identifies invalid fields without displaying their contents.

### Telnyx trial

Telnyx documents testing credit for the Trial tier and permits one local number and one verified test phone. Review the account level and promotional credit before reserving a number, configuring a voice application, or testing a live call. The Windows checker `scripts/check-nexus-telnyx-trial.ps1` uses read-only requests to check credentials, credit, verified numbers, existing numbers, and programmable voice applications. It prompts for the API key privately and reports only counts and status.

The separate `scripts/nexus-telnyx.mjs` gateway accepts signed callbacks at `POST /voice/telnyx`. An incoming call can be answered only from the verified cell. An outbound call requires a local operator to type `call` and can dial only that cell. The same PIN gates speech transcription in both directions. A test call accepts one question, sends the transcript to local Ollama, speaks the response using the carrier voice, then hangs up. Telnyx handles transcription during the call.

Live operation requires a Telnyx Call Control application with its own HTTPS webhook, a trial number assigned to the application, and an outbound voice profile. Point a dedicated HTTPS connector at the gateway's loopback port `8772`. The gateway expects `TELNYX_API_KEY`, `TELNYX_PUBLIC_KEY`, `NEXUS_TELNYX_CONNECTION_ID`, `NEXUS_PHONE_NUMBER`, `NEXUS_PHONE_OWNER_NUMBER`, `NEXUS_PHONE_PIN_VERIFIER`, and `NEXUS_PHONE_LOCAL_MODEL` in the private process configuration. The PIN verifier is a 16-byte hexadecimal salt and 32-byte hexadecimal scrypt digest separated by a colon. Set `NEXUS_TELNYX_TRIAL_ENABLED=1` only for a deliberate live run after checking the account, coverage, and credit.

Run `node --test scripts/nexus-telnyx.test.mjs` for the simulated signed carrier flow. A real cell-to-Nexus call and Nexus-to-cell call still require carrier setup and acceptance. [Telnyx trial limits](https://developers.telnyx.com/docs/account-setup/levels-and-capabilities/trial) · [Voice API webhooks](https://developers.telnyx.com/docs/voice/programmable-voice/voice-api-webhooks)

### Telnyx-hosted voice assistant

The hosted assistant can use the local Nexus phone model through a separate HTTPS bridge. On Windows, run `scripts/start-nexus-telnyx-assistant.ps1` and enter the cell verified in Telnyx. The launcher verifies the staged connector and local Ollama model. It issues a 30-minute base URL and a fresh key for the Telnyx Integration Secret. Set the assistant's custom model to `nexus-phone` and enable `forward_metadata` for the custom LLM. The bearer key and `telnyx_end_user_target` must match before the bridge invokes the local model. Requests without caller metadata receive a static connection message. The bridge accepts no tools and provides no workspace data.

Use `node --test scripts/nexus-telnyx-assistant.test.mjs` to check the API and access controls locally. Real carrier tests require a voice number attached to the assistant and eligibility for inbound and outbound calls. The bridge cannot place calls itself. [Custom LLM setup](https://developers.telnyx.com/docs/inference/ai-assistants/custom-llm) · [Hosted phone setup](https://developers.telnyx.com/docs/inference/ai-assistants/no-code-voice-assistant)

### Sinch free Voice API v2 trial

Sinch documents one free test number with a two-week inbound calling window. Outbound calls on Trial go only to a verified phone. Live phone calls draw down test credits. Voice Relay is listed at zero per minute during public preview. Confirm the account's eligibility and credit before any live test. [Trial rules](https://support.sinch.com/hc/en-us/articles/58114067584019-What-are-the-limits-of-a-Voice-API-v2-trial-account-and-how-do-I-upgrade) · [Voice Relay pricing](https://sinch.com/pricing/voice/)

`scripts/nexus-sinch-trial.mjs` provides the separate trial routing. It verifies signed, recent inbound callbacks, accepts only the configured owner and test number, and issues a single-use WebSocket address for that call. The relay passes speech transcripts to the local Nexus phone model for brief replies. Run `node --test scripts/nexus-sinch-trial.test.mjs` for the local simulation.

On Windows, `scripts/start-nexus-sinch-trial.ps1` checks the connector and local Ollama model. It prompts for the free Sinch number, verified cell, Voice service ID, and project access credentials. The project access secret goes into a masked prompt. Setup retrieves the signing secret through a read-only request for that Voice service and passes it to the gateway in local process configuration. It exposes a temporary HTTPS callback for up to 30 minutes on a separate loopback port. It saves the webhook automatically for an unconfigured service or replaces the same Nexus trial route after restart. It reads back the saved URL and preserves any other configured call behavior.

The launcher starts with both test directions disabled. After confirming the active free number and sufficient trial credit, `allow one callback` accepts one incoming call from the verified cell and `call with trial credit` requests one call to it. The outbound request stays local until the operator sends it and will not retry automatically. Live carrier acceptance remains pending. [Voice setup](https://developers.sinch.com/docs/voice-2.0/getting-started/) · [Voice Relay](https://developers.sinch.com/docs/voice-2.0/tutorials/voice-relay/)
