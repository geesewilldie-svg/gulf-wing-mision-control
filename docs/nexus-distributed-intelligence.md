# NEXUS Core - Distributed Intelligence Manager

## Development increment

The manager lives in `lib/core/distributed-intelligence.mjs` and uses the existing
Operations environment root and emergency stop. Its two graph nodes are delivered
by the same Core/Galaxy/Graph and wallpaper export contract. No independent agency
database or paid provider has been introduced. There is no autonomous external
routing: the existing personal assistant router is unchanged.

AI Horde volunteers supply the models they independently host. This is not a
distributed layer-sharding implementation or a way to load arbitrary giant
models. Worker/model labels are reported, not weight attestations.

### Operator verification (Node 24+, no additional dependency)

Use an isolated test data directory. The following PowerShell commands make
the opt-in and public nature of each operation explicit:

```powershell
$env:NEXUS_OPERATIONS_ENV = "test"
$env:GW_SYNC_DATA_DIR = Join-Path $PWD ".gulf-wing-core-check"
$env:NEXUS_HORDE_ENABLED = "1"
npm run core:intelligence -- status
npm run core:intelligence -- catalog --confirm-public
npm run core:intelligence -- smoke aperture --confirm-public
# Only if an online worker and practical queue are available:
# npm run core:intelligence -- smoke qwen --confirm-public
Remove-Item Env:NEXUS_HORDE_ENABLED
npm run core:intelligence -- status
```

The anonymous provider only receives one of two hardcoded arithmetic questions.
No custom request text, history, attachments, credentials, child conversations,
company data, or confidential family records are supported. Provider output is
checked as an exact integer and not surfaced as an instruction or stored.
The local SQLite ledger records approved model labels, attempts, coarse
outcomes and numeric timing/kudos only. Limit: three generation attempts per
UTC day in the same environment/data directory, counted before submission.
A pending request blocks further same-day submissions; errors are counted and
never automatically retried. Separate data roots/hosts do not share this
ledger. The emergency stop blocks new submissions, not a request already
submitted to the volunteer service. HTTPS, bounded responses, finite timeout,
no redirects, no credentials, and no paid fallback are mandatory.

The provider is paused by default, forbidden in production and only enabled
in explicitly opted-in test or staging. The graph reports recent success for ten
minutes, not actual worker attendance, uptime, or model quality. The graph itself
does not perform network calls. The local data directory contains operational
state; do not commit it. No real-money service charges were incurred; existing
network and electricity are not represented as free resources.

### Evidence (2026-12-17)

Direct integrated manager catalog call succeeded; both allowlisted model
labels were listed with one worker each. The Qwen label reported a much larger
queue (3,538) and was not submitted during this integration retest.
One direct anonymous Apertus 8B generation through the new manager returned
the expected integer, with an end-to-end generation duration of 4,065 ms,
queue wait 0.33036 sec, 3 kudos, $0 provider charge, and persisted pass status.
A previous separate browser API test exercised both Apertus and Qwen labels;
it was not the integrated manager. DeepSeek V4 Pro has not been verified
available. No live access from the installed production app or mobile device
has been established.

Regression:

```sh
npm run test:core-intelligence
node --test scripts/operations/agent-graph.test.mjs
```

Source and docs: https://oai.aihorde.net/docs and
https://haidra-org.github.io/AI-Horde/how-to/send_text_generation_requests/ .

Before broadening beyond these synthetic checks, require a trusted private
worker or separately reviewed public-purpose policy and workload API,
per-host/cluster-wide quotas, consent, cancellation, release checks, and
explicit production approval.

See [the private compute grid development increment](./nexus-private-compute-grid.md)
for the shared owner-authorized node registry and non-executing placement lab.
