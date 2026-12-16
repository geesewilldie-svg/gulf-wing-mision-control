# Agent Operations operator and deployment runbook

## Start safely on the existing workstation

1. Preserve the existing checkout, private runtime directory and all active Codex work. Use the reviewed `codex/nexus-agent-operations` candidate in an isolated checkout. This branch is based on verified feature commit `42d7945ca5587145bc91e6ccc65395777c5c1d3f`, not the older remote `main`. Do not bypass the Windows updater's `feat/nexus-agent-router` branch guard. Merge/release approval and an idle installation window precede replacing the installed app.
2. Use Node 24+, `npm ci`, `npm run build -- --webpack`, and `npm run typecheck`. Keep development and business data outside Git. Production may use the repository's normal Turbopack build after local acceptance; the recorded Cloud build uses webpack.
3. Set `GW_SYNC_DATA_DIR` to the existing host's private data root. Set `NEXUS_OPERATIONS_ENV=test` initially. Start the app using the existing pairing/launcher procedure. Pair a Controller device. Open `/nexus`, then **Sales & Agents**. No port or firewall changes are required for local worker operation.
4. Fill Company settings with verified identity, business mailbox, service territory, offered services and exact approved domains. Save. Default agents are supervised. Keep the new spend limit at $0. Add subsidiaries through company records; no new real service account or repository is created.
5. In a separate terminal, with the same runtime variables and checkout, run `npm run operations:worker`. Ctrl+C stops only that worker. `npm run operations:worker -- --once` runs at most one queued job. For unattended local operation configure an owner-approved OS task/process supervisor after device acceptance. The worker runs only while the host is awake; no cloud hosting or 24/7 guarantee is supplied.
6. Queue a summary, approve the exact operation in **Agents & jobs**, then Refresh status. The summary must have a verified completed result. Assisted/blocked/error/uncertain jobs are not completed jobs. Schedules allow only internal summary/scoring/research; the default daily summary schedule requires approval for each supervised run. Select autonomous only for expressly approved internal action classes.

## Government records and existing prospects

1. Obtain an official permitted export directly from the issuing agency. No agency connector or scraping authorization is assumed.
2. In Import records, enter a stable issuing-agency/jurisdiction label and an optional newly-licensed cutoff. Upload canonical CSV or paste its contents.
3. Preview and check new, refresh, unchanged, conflicting and review-match counts. Apply the reviewed token. Resolve possible duplicate source matches individually. Use Lead radar & CRM to qualify, assign and record opt-outs. Reviewed consolidation requires current revisions and retains the archived original.
4. To seed from Nexus's existing co-hosting leads, choose **Prepare existing leads for review**. It reads non-test records from the original Gulf Wing Cohosting pilot and fills the CSV/source fields. This read is refused in other company contexts. Preview and apply explicitly. Do not treat imported legacy IDs as actual government license numbers. Legacy records without issue dates cannot become newly licensed.
5. Review source/license history separately from the editable sales qualification. Deleting/suppressing a sales contact does not establish government revocation or erase its source record.

## Business website connector

Runtime names only (configure values securely; never paste them into chat or commit them):

- `GW_SYNC_DATA_DIR`
- `NEXUS_OPERATIONS_ENV`: `test`, `staging`, or `production`
- `NEXUS_PROSPECT_INTAKE_KEYS`: secure JSON mapping of exact company IDs to independent service secrets, each at least 40 characters. No default secret is shipped.
- `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`: optional installed browser executable for local tests/companion.

A permitted website server sends `POST /api/integrations/prospects` with JSON:

```json
{
  "eventId": "unique-stable-website-event",
  "name": "Business name",
  "email": "business@example.test",
  "phone": "",
  "address": "",
  "message": "Requested services",
  "optIn": true
}
```

Only set optIn when actual consent was collected. Use a stable event ID across retries. Headers:

- `X-Nexus-Company`: exact configured company ID.
- `X-Nexus-Timestamp`: current Unix milliseconds, decimal, within five minutes.
- `X-Nexus-Signature`: lowercase hex HMAC-SHA256 of `company + "\n" + timestamp + "\n" + JSON.stringify(body)` using that company's dedicated service secret.

The sender must canonicalize using the same property order/JSON serialization. Send from a backend; never embed service keys in a public website bundle. Capture `accepted` and `leadId` as the receipt. Changed payloads with reused event IDs are refused. No success can be claimed for the actual website until a real owner-approved test is received in the intended company. The laptop must be securely reachable for remote intake; do not expose raw Controller ports or purchase a tunnel/hosting service. If no existing approved route is available, keep remote intake blocked and use local CSV/manual capture.

## Desktop companion — local personal opt-in

1. In company policy, explicitly allow `desktop` and only exact permitted public HTTPS domains. Platform restrictions still govern. Registration, posting, messages, identity challenges, payments, passwords and committing submissions remain human tasks.
2. On the actual host run `npm run operations:companion -- gulf-wing-cohosting`. It launches a **visible isolated business Chromium** profile and creates a one-hour permission session. A display/browser runtime and Playwright Chromium are needed. Use `npx playwright install chromium` only if a compatible local browser is absent. This uses local free software, not hosted browser compute.
3. The bridge listens only on `127.0.0.1` at a system-assigned port. The generated bridge secret stays in the encrypted vault. Do not expose/forward that port or copy the session secret.
4. In Desktop, request an exact allowed navigation, accessible-link click, text-field fill or permitted non-submitting key. Provide the current exact page URL for non-navigation actions. Approve that exact command in Agents & jobs. The worker checks the session, signed response, command digest, job/lease, current policy and outcome. A receipt only establishes that browser action, not business signup or delivery.
5. Escape in the browser, Ctrl+C in the companion terminal, Revoke companion, global stop, company pause, permission expiry or five minutes inactivity revokes control and closes the isolated browser. UI command errors do not bypass a challenge. Native OS cursor/keyboard and global OS hotkeys are not provided; this companion never owns the user's physical input devices.
6. Listed restricted social/marketplace platforms stay assisted even when their host is manually added to the domain list. Use an approved official connector for them.

The companion uses a new isolated profile for each session and never reuses personal sessions. Read-only request filtering blocks many interactive websites by design. Use the ordinary human browser for unsupported work; do not disable guards to make it work.

## Credentials, accounts and outreach

Generate a vaulted password reference in Company settings or save/rotate/revoke a named reference using the Controller credential operations. Values are not returned in snapshots. Account credential binding uses an existing encrypted reference. No credential is requested merely to prove a connector exists.

Record an official signup URL and dated pricing/delegation evidence in Accounts. All of genuine free pricing, no trial, no payment method, permitted delegation, approved exact domain, verified company facts and company mailbox are required. Missing/uncertain checks block evaluation. Even eligible platforms remain assisted until an actual permitted registration adapter exists. Owner receipts are labeled owner-reported, never automatically verified. Never duplicate registration after an uncertain result.

Draft creation does not send email. Approve the individual draft and export it to a business email client for personal review. Record responses/opt-outs; the next export rechecks suppression, ownership and response state. Actual business mailbox OAuth, inbox synchronization and transactional delivery receipts are pending adapters. Do not enter guest booking conversations, mass DM, evade API restrictions, or purchase leads.

## Backup, rollback and recovery

- Run `npm run operations:backup`; it writes a consistent `VACUUM INTO` snapshot beneath the selected private environment root. `-- --include-vault` also copies the local master key when present; key custody must be secured independently. Neither backup command uploads anything. Browser profile contents are not included.
- A new operations schema is separate from existing Foundation/business files; initial creation makes a private pre-v1 database snapshot before schema installation. Newer versions fail closed.
- Before restore, global stop, revoke/close all companion sessions, stop the operations worker and web server, and confirm no other process uses the database. Preserve the current database/WAL/key and original backups in a private dated directory. Restore only a validated snapshot from the **same** environment/company trust boundary, with its matching vault key if encrypted references are needed; never mix test and production keys. Do not manipulate a live WAL database.
- Validate the restored copy with SQLite `PRAGMA integrity_check` and `PRAGMA user_version`. Browser grants and outbound artifacts must be reviewed/revoked before resuming. Reconcile website event IDs from the backup point forward; restoring old event history may otherwise reaccept an event whose newer receipt was lost. There is no live email outbox adapter in this release.
- To roll code back, stop this worker/companion and return the app to the preserved prior commit. Existing Nexus/employee data is not downgraded or erased. Keep operations data for the next compatible version. Do not run Update-Nexus.cmd on this candidate to bypass its branch guard.


## Signed browser reply upgrade

Restart the operations worker and companion together when installing this review candidate. Replies now bind the company, session, job, lease, fresh nonce and exact request deadline, with a 16,000-byte limit. Old, stale or oversized replies produce an uncertain outcome for personal inspection; never automatically replay them. Company/global stops cancel outstanding review grants for unfinished work. A resume requires fresh requests; completed approval history remains intact.
