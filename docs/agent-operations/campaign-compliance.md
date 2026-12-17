# Campaign Compliance — development checkpoint

## Purpose

The next Facebook campaign specialist after lead generation and engagement is a supervised, tenant-scoped evidence reviewer. It never posts, sends messages, purchases ads, joins groups or approves itself to do so. No new service, paid connector or model subscription is required.

The root agent is **Campaign Compliance**. When an authorized worker reviews a queue, it can create and name scoped, registered children as needed: Group Rule Sentinel, Duplicate Guard, Contact Permission Steward and Claim Integrity Reviewer. All inherit the existing parent permissions, pause/stop, tenant, depth and budget restrictions. The shared agent registry feeds the Core, Galaxy, Graph and neural-wallpaper surfaces; no duplicate static node is added.

## Review workflow

1. Open Agent Operations > Campaign Compliance. Import a Gulf Wing campaign tracker CSV with its original headers: Index, Planned date, Eastern time, Group, Facebook URL, Audience, Provisional short draft, Execution status as of Dec 15, Verified post URL. Supply an accurate source label, account and historical observation time. The import is transactional and idempotent; it never asserts current group permission.
2. For each relevant group and exact sender account, inspect the actual group membership, permitted category, posting intervals and days, and publication/pending history. Record evidence, source and observation time. Category or permission ambiguity holds the draft. Review records expire after seven days; activity-history checks expire after 24 hours. The engine conservatively imposes a 24-hour minimum interval even if a group permits more frequent posts.
3. Confirm business claims and exact wording against approved facts. Avoid identical copy across groups, repeat submissions, unresolved receipts, and duplicate outreach across subsidiaries. Record the matching post permalink and observed status when evidence is available.
4. In the manual contact lane, use an existing active lead and documented opt-in; check portfolio-wide opt-outs, sender and channel. Messenger stays assisted only. A commercial email draft needs an opt-out instruction; this is not a certification of legal compliance. No provider credential, dispatch queue or publishing permission is granted by this module.
5. Run the root's summary review in its authorized execution mode; child specialists are created or reused only when their category needs work. The output is **held** or **ready for human review**, not authorized or published. Changes in material evidence invalidate previous review. Authorized publishing, where applicable, remains a separate process in the existing campaign system.

## Validation and release boundary

Synthetic Node/SQLite tests cover permissions, expiry, cadence, unresolved outcomes, duplicate detection, transactional tracker imports, portfolio opt-outs, worker delegation and graph registration. Historical Gulf Wing campaign records can be replayed in a private disposable SQLite fixture; do not commit the actual tracker, message content, contact information or campaign receipts to source control. No live posting or sender authentication is required for this replay.

This is a development-only checkpoint. Production merge and deployment, actual live account/rule verification, and laptop wallpaper installation are separate steps. Approval and current platform evidence remain required for any proposed external action.
