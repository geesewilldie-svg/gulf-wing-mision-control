# Gulf Wing operational-event inbox

This branch adds a dedicated server-to-server receiver for the separate Gulf Wing property-service app. It is disabled until configured. It does not use, expose, or change Controller/display pairing, named app accounts, the shared workspace, business-knowledge records, banking, payments or payroll. It accepts a small operational event summary into a separate append-only SQLite inbox for operator review.

## Product and pilot scope

**NEXUS Service Pro** is the commercial name of the existing Gulf Wing Turnovers app. Gulf Wing Technologies owns the product; Gulf Wing Cohosting is the internal pilot and can keep its own branding. Service Pro runs independently, and this Mission Control connection is optional. Service Pro remains the system of record for jobs, including both residential housekeeping and vacation-rental turnovers. Only the minimal receipt fields below cross the connection; residential access instructions, cleaner identities and homeowner messages do not. This name does not change the existing protocol, routes, or repository.

## Host configuration

Use Node 24 and persistent local storage. Supply `GULF_WING_COMPANY_ID` (1–120 ASCII letters, digits, underscores or hyphens) and `GULF_WING_INTEGRATION_KEY` (64 lowercase hex characters representing 32 random secret bytes) through the Nexus host's secure environment. Generate the key in a trusted password manager or terminal; enter it directly into host secrets, never chat, source control or browser/mobile configuration. The app sender must use the identical company ID and key. Controller pairing codes are unrelated and must not be reused.

The data directory is `GW_SYNC_DATA_DIR` when configured, otherwise `.gulf-wing` beneath the process working directory. The receiver creates `gulf-wing-integration.sqlite` there; include this database in the host backup plan separately from the service app's authoritative database/photos. Keep the directory private. Persist it across restarts; stateless/serverless filesystems cannot establish durable receipt. SQLite's WAL and busy timeout support short concurrent writes on one host; this is not a multi-host distributed database.

The hosted Gulf Wing app requires an actual internet-reachable HTTPS Nexus origin. A GitHub URL, a laptop's `localhost:3000`, or a LAN-only HTTP address does not provide that connection. Configure approved connectivity, access logs without secrets, request limits and availability before enabling forwarding. TLS termination must preserve the raw request bytes and signature headers. No public hosting or credentials are provisioned by these files.

## Protocol v1

- `POST /api/integrations/gulf-wing/handshake`
- `POST /api/integrations/gulf-wing/events`

Both require JSON, no browser `Origin` header, and a raw body of at most 16 KiB read within 10 seconds. Signatures use HMAC-SHA256 with the **decoded hex key bytes** over `timestamp + '.' + rawBody`. Send Unix seconds in `x-gw-timestamp` and lowercase hex digest in `x-gw-signature`. Timestamps must be within 300 seconds of the receiver's clock. Responses on success use the same signature headers over their exact response bytes; the sender must verify them, not trust a green HTTP status alone. Do not put secrets or job payloads in URLs.

A handshake body contains exactly `version:1`, `companyId`, and `nonce` (32 lowercase hex characters). Its signed response contains exactly `version:1`, `companyId`, the same `nonce`, and `service:'nexus'`. A new unpredictable nonce on each attempt prevents an earlier response from satisfying a later handshake. No database is created by a handshake.

An event body contains exactly `version:1`, `companyId`, `eventId`, `eventType`, `jobId`, and `occurredAt`. IDs follow the company ID character/length constraints. Event types are restricted to `job.assigned`, `job.submitted`, `job.approved`, and `job.rework`. Timestamps are canonical UTC ISO strings with milliseconds, such as `2026-11-14T15:00:00.000Z`. Unknown fields and event types are rejected. No property names/addresses, customer contacts, photos, access instructions, compensation or payment details are accepted.

The signed acknowledgement is exactly `version:1`, `companyId`, `eventId`, `accepted:true`, and `duplicate:boolean`. Receipt and acknowledgement occur only after a durable insert/commit. Re-delivering the same semantic event is safe. Reusing its event ID for a different payload returns 409 and preserves the original. The source's event ID is the reconciliation key; restarting either service does not create another inbox row for that event.

Receipt reads and duplicate acknowledgements verify the retained row identity, canonical payload and stored checksum. Inconsistent rows return an unavailable error rather than a misleading receipt; backup verification applies the same check. This is a storage consistency check, not proof of job completion.

Events remain an immutable history, including out-of-order arrivals. They do not overwrite a current job state or trigger automation, so an older arrival cannot revert an approved job. The service application remains authoritative. An approved event does not authorize a payment or prove cleared funds. The event inbox does not grant customers/workers Nexus access.

## Operator review and recovery

From this repository, with the Nexus host's normal environment loaded, run:

```sh
node scripts/gulf-wing-inbox.mjs
```

The local operator command prints the latest 200 accepted events for the configured company, with receipt times. To verify an older receipt when the sender has its exact event ID, run:

```sh
node scripts/gulf-wing-inbox.mjs --event-id evt_example
```

This returns a JSON array containing the matching receipt or `[]`. It searches the configured company's local database only, not another host or the sender's queue. No match means this database has no matching receipt; it does not establish that another host never received it.

If you only have the exact job ID, search that job's retained history instead:

```sh
node scripts/gulf-wing-inbox.mjs --job-id job_example
```

This finds up to 200 matching receipts (newest received first), including receipts outside the default snapshot. It is case-sensitive and local only; the web and signed remote inbox still return the bounded latest snapshot. Select only one filter at a time.

There is no unauthenticated inbox read endpoint. This is a read command for a trusted local operator, not a mobile/customer API. It does not export or print the integration key.

Never rotate the company ID/key while an ambiguous sender request is unresolved. Coordinate sender and receiver changes and retain source event IDs. A changed company ID selects an isolated inbox namespace. Keep clocks synchronized. After host/database restoration, reconcile accepted event IDs with the sender's durable queue before continuing; duplicates remain safe. Revoke the integration by removing its key from both hosts. Disabling this receiver does not disable Controller sync, and Controller credentials cannot bypass receiver authentication.

## Validation

`node --test scripts/gulf-wing-integration.test.mjs` exercises disabled/invalid configuration, signed nonce acknowledgements, signature/time/company rejection, strict minimal payloads, size/type limits, durable duplicates/conflicts across restart, and out-of-order receipt. Fixtures are temporary and synthetic. `npm run typecheck` validates the new Next route modules. These checks do not establish deployed HTTPS connectivity, host backup schedules or a running cross-project connection.

## Dedicated deployment option

A small signed-inbox HTTP host and a Render deployment blueprint are now available without exposing Controller routes. See [receiver deployment](gulf-wing-receiver-deployment.md) for the exact boundary, local validation and remaining hosting/operator-inbox acceptance. No cloud deployment or laptop inbox synchronization is established by those files.

## Active Nexus build reconciliation — November 30, 2026

The receiver and dedicated host from `codex/gulf-wing-app-integration` (source commits `d8d2ec5` and `28f667e`) are now included in the active `feat/nexus-agent-router` build. This closes the branch mismatch; it does not configure or deploy an integration. The separate employee repository was inspected at staged launch commit `3e6bede` on `codex/coordinated-launch-preparation`; its deployed pilot branch remains `codex/gulf-wing-service-platform`. Staged source is not evidence of the currently deployed version.

The employee backend remains authoritative. The current API is a manager-triggered, one-way minimal event sender with a durable queue and signed acknowledgement. It does not expose full properties/jobs/timesheets to Nexus, allow Nexus to assign jobs, mirror company records or bind a cloud inbox to the laptop workspace. Those require additional explicitly scoped APIs and authorization; do not implement them by reusing Controller workspace sync.

### Current acceptance evidence

- Eight receiver/dedicated-host tests passed: signed boundaries, strict payloads, separate persistence, duplicates/conflicts and restart behavior.
- Five employee sender tests passed: role/origin checks, exact retry payloads, pending-configuration protection, concurrency and revoked-session handling.
- The supplied `platform/scripts/check-nexus-pair.mjs` passed against this active receiver: actual synthetic job workflows, six allowlisted events, deliberate acknowledgement loss after commit and duplicate-safe retry. Disposable generated credentials/data were used; transport was in-process, not hosted HTTPS.
- Current Nexus production build and TypeScript passed.
- The supplied read-only public health/readiness/anonymous-access probes could not confirm the Render pilot from this environment. No credentials, live events or business data were sent. This is an unavailable observation here, not evidence that the pilot itself is down.

### Remaining operational boundary

1. Choose the intended operator inbox: the laptop-local receiver or a dedicated always-on cloud inbox. A separate cloud disk will not appear automatically in laptop Mission Control. The latter needs a separately authenticated read integration/UI before claiming workspace visibility.
2. Provision/review the receiver host, HTTPS reachability, persistent disk, backup/restore and monitoring. The existing blueprint is preparation; no Render management connection is available in this task. No paid resources were created.
3. Configure matching dedicated company/key settings directly in both service secret stores. No keys are requested in chat, logged or committed.
4. Verify signed hosted handshake, an explicitly approved synthetic event in the intended operator inbox, restart persistence, lost-ack retry and revocation. A handshake alone does not establish durable storage.
5. Keep the employee app operational independently of Nexus and preserve pending events during receiver outages. Current sync is manual; there is no background delivery worker.

Do not mark the integration connected, production-ready or fully bidirectional based on these local tests.

## Co-hosting inbox view and remote reads — November 30, 2026

Nexus → Co-hosting now has an explicit **Read employee app inbox** action. It shows up to 200 latest receipts with company, source, job/event IDs and occurrence/receipt times. Reading/clearing does not assign jobs, acknowledge business work, mutate the workspace, invoke AI or create a job mirror. Mounting the tab does not read automatically. Display-only/anonymous access is refused; losing access/unmounting/clearing cancels the browser request. A failed refresh removes old results.

The Controller-only same-origin POST `/api/sync/business/inbox` reads the local configured-company SQLite inbox by default. To read a separate hosted receiver, configure `GULF_WING_INBOX_URL` as its exact HTTPS origin and `GULF_WING_COMPANY_ID` as the intended company on the laptop Nexus server. Set `GULF_WING_INBOX_READ_KEY` securely on both hosts to a separate random 32-byte lowercase hex key. It must differ from `GULF_WING_INTEGRATION_KEY`; never use Controller pairing, employee/customer tokens or the sender write key. No browser receives either service key. Remote-only laptop reads need the company and read key, not the sender write key. Local reads retain the existing receiver configuration requirement. Restart services after changing secure configuration.

The receiver's new POST `/api/integrations/gulf-wing/inbox` accepts exactly `{version:1,companyId,nonce}` signed using the separate read key and the existing timestamp/raw-body protocol. A signed reply includes exactly `{version:1,companyId,nonce,service:'nexus',events:[...]}`. Each event projects only the seven documented receipt fields. The reader enforces nonce/company/service/freshness/signature matching, no redirects, an eight-second fetch budget, 256 KiB response bound, at most 200 validated distinct event IDs and no local fallback on remote failure. Read credentials cannot submit events; write credentials cannot read this route. Both the dedicated host and Next receiver expose it; without a distinct read key it is unavailable. The dedicated host continues to exclude Controller/UI routes.

The machine read endpoint does not create customer accounts, roles or multi-tenant access control. One configured company remains the boundary. It creates no laptop replica, background sync, export or delivery acknowledgement; the displayed data is a point-in-time read of history. Clearing the view does not delete retained events. This is transport integrity under shared service credentials, not independent attestation of job completion.

Validation: 12 desktop/phone protocol/API/view/spacing checks, eight receiver/HTTP regressions and the original cross-project synthetic sender/receiver contract passed; production build and TypeScript passed. Tests cover read/write key separation, browser-origin refusal, stale/wrong-nonce/wrong-company/unsigned/oversized responses, redirect refusal, durable restart reads, explicit UI reads and stale result clearing. Populated desktop/phone screenshots were reviewed. No actual cloud service, matching live secrets, persistent provider disk/backups or laptop-to-cloud acceptance was configured or claimed.


## Reconcile a job receipt from Nexus

Open **Nexus → Co-hosting → Read employee app inbox**. Check that the company and source are the expected ones. Paste a job ID or event ID into **Find by job or event ID**. The search is case-insensitive. Combine it with **Receipt type** to find assigned, submitted, approved or rework-requested historical receipts. Both filters apply only to the loaded snapshot of up to 200 latest receipts, persist across refresh/retry, and reset when the inbox is cleared. A rework receipt does not establish that rework is still outstanding. Filtering does not query older events or send anything to the employee app. An empty search result is not evidence of a failed delivery; check the snapshot source, the sender's delivery status, and the retained receiver history where appropriate.

For local acceptance, the Nexus browser suite submits a generated signed job event to the real local Next.js receiver, replays it, and verifies the Controller can find one receipt through the real Co-hosting screen on desktop and mobile. It uses disposable storage and keys, not an employee session or a real job. Actual sender-to-host-to-laptop acceptance remains a separate step; run it only with an isolated test sender or a confirmed test-only queue after the intended HTTPS receiver, persistent storage, separate read key, and backups are configured.
