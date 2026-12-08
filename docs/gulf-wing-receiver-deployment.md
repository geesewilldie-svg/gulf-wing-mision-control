# Dedicated Gulf Wing inbox deployment

A minimal deployable inbox host is prepared. It reuses the existing signed receiver and serves only:

- `GET /healthz` checks access to the inbox directory and checks the schema when the SQLite database exists. An empty directory can pass this check before the first event.
- `POST /api/integrations/gulf-wing/handshake`.
- `POST /api/integrations/gulf-wing/events`.
- `POST /api/integrations/gulf-wing/inbox`, available only with a separate `GULF_WING_INBOX_READ_KEY`.

All other paths, including Controller pairing/workspace routes and the Mission Control UI, return 404. No customer/employee signs in here. This component receives the allowlisted minimal event summaries only; it does not execute agents, control a laptop, collect money or expose the Controller.

## Hosting choices

Use the existing Next.js receiver on the actual Nexus host, or deploy this small inbox component on a dedicated HTTPS service. If the Mission Control operator needs the same local inbox, run it with the intended shared persistent `GW_SYNC_DATA_DIR` on that host. A separate cloud instance does not automatically synchronize its SQLite file into a laptop's Mission Control UI. Its operator can inspect it with the local CLI on that service. Do not claim a connected operating-system UI merely because the component is hosted.

`deploy/render-gulf-wing-receiver.yaml` prepares a paid Render service and persistent disk and targets `feat/nexus-agent-router`. Review the service and disk charges before applying the blueprint. The Docker image copies the receiver, its small HTTP host and the local operator inspection and backup scripts. The dedicated Docker ignore file keeps other workspace/source credentials out of that build context. It installs no npm dependencies and runs as the node user on Node 24.

Configure these in that service's secure environment settings:

- `GULF_WING_COMPANY_ID=gulf-wing-cohosting` (or another agreed company identifier).
- `GULF_WING_INTEGRATION_KEY`: a dedicated random 32-byte key, 64 lowercase hexadecimal characters. Generate/store privately; never reuse AWS keys, app passwords or Controller pairing.
- `GULF_WING_INBOX_READ_KEY`: a separately generated 32-byte key in the same format. Set it on the receiver and laptop Nexus server for hosted inbox reads. Both key fields are private inputs in the blueprint.
- `GW_SYNC_DATA_DIR=/app/.gulf-wing`: attach a persistent disk here and verify the runtime user can read/write it. Define its backup/retention separately.
- `HOST=0.0.0.0`; Render provides PORT and public HTTPS termination.

After the actual public URL exists, configure the Gulf Wing application host with `NEXUS_URL` equal to that exact HTTPS origin, plus matching `NEXUS_COMPANY_ID` and `NEXUS_INTEGRATION_KEY`. Do not use a repository URL, localhost, signed-in Controller cookie or pairing code.

Use an isolated sender or confirm its queue contains only approved synthetic events before using **Integrations → Verify and sync**. Confirm the event ID in the intended inbox using `node scripts/gulf-wing-inbox.mjs --event-id evt_example` with the actual receipt ID on the service host and **Read employee app inbox** in laptop Nexus. Check the same event ID after a receiver restart and verify that retransmission yields one receipt. Verify key revocation before enabling real business delivery.

## Back up and rehearse recovery

Run the operator commands on the inbox host, with `GW_SYNC_DATA_DIR` pointing to the live inbox. Use a private, writable destination outside the live inbox directory on a filesystem that supports hard links.

```sh
node scripts/gulf-wing-inbox-backup.mjs backup /private/backups/gulf-wing-inbox-2026-11-30.sqlite
node scripts/gulf-wing-inbox-backup.mjs verify /private/backups/gulf-wing-inbox-2026-11-30.sqlite
```

The command uses SQLite's online backup API so committed receipts in the write-ahead log (WAL) are captured even while the receiver is running. It checks SQLite integrity and validates each stored receipt against its lookup keys, allowed fields, and replay digest before publishing to a new destination. The same checks run when verifying an archive. The command needs filesystem access to the inbox and backup directory. It uses no service keys and prints no receipt data.

Store a private copy off the receiver disk. To rehearse recovery, verify the archive and copy it into a fresh private directory with the name `gulf-wing-integration.sqlite`. Point an isolated receiver or the inbox inspection command at that directory. Reconcile a known synthetic receipt ID with the sender, then replay the same synthetic event against the isolated receiver and confirm it reports a duplicate. Keep the live database and its WAL files intact during the rehearsal. Backup scheduling, off-disk retention and provider restore acceptance are separate deployment steps.

## Local recovery check

Run `npm run test:gulf-wing-inbox` with Node.js 24. This suite uses generated test keys, disposable SQLite databases and a loopback listener. It does not contact the pilot, a hosted receiver or the laptop. The backup rehearsal verifies that committed receipts survive recovery, replays are deduplicated, and a restored inbox can accept new receipts without modifying the original inbox or archive.

This is a preflight check, not approval or evidence of production recovery. Before enabling real delivery, verify private off-disk retention and restore on the chosen host, then confirm a synthetic receipt from the sender to the actual Nexus inbox. Keep the standalone Turnovers launch decision separate.

## Executed checks

On November 17, 2026, the existing receiver plus new HTTP-host tests passed: **8 tests**, including missing configuration, closed Controller paths, Origin/signature rejection, signed event acknowledgement, exact duplicate handling and persistent SQLite after a host restart. The actual Gulf Wing sender/receiver contract check also passed locally.

The dedicated image built successfully and accepted a signed synthetic event under a non-root user, with a read-only root filesystem and disposable writable inbox. Controller routes remained unavailable. This is not evidence of a deployed Render service, an actual provider disk/backup, matching hosted secrets, public TLS or visibility in the operator's Mission Control UI. No external job events were sent.

The Co-hosting UI now supports explicitly reading this cloud inbox via an authenticated server-side connection. Configure the distinct read key securely on both the cloud receiver and laptop Nexus, plus the company and `GULF_WING_INBOX_URL` on the laptop. See [inbox read configuration](gulf-wing-app-integration.md#co-hosting-inbox-view-and-remote-reads--november-30-2026). This source capability has fixture acceptance only; provider deployment and actual workspace visibility still require live acceptance. Do not reuse the write key or expose the local SQLite file.
