# NEXUS Performance Analyst — development checkpoint

A company-scoped Intelligence division worker measures campaign results, conversion, cost per lead, customer acquisition cost, attributed revenue and returns. It is an internal evidence analyst, not an ad buyer or bookkeeping service. It requires no new paid provider.

## Operator workflow

1. Select the company in Agent Operations. Under **Agents & jobs**, queue or schedule Performance Analyst. The root defaults to supervised. Existing job lease, approval, pause, and schedule rules apply.
2. View the result in **Persistent jobs and schedules**. The authorized root creates/reuses four named children: Measurement Evidence Steward, Campaign Effectiveness Analyst, Conversion Funnel Analyst, Revenue & Return Analyst. Each inherits root policy and requires independent job authorization. The registry feeds Core, Galaxy, Graph and neural wallpaper; an actual registered worker replaces the planned analytics node.
3. The report reads non-merged CRM pipeline records and historical campaign and acquisition receipt status counts. These are distinct from campaign cohort measurements. Neither a recorded receipt nor a CRM won stage proves revenue.
4. Use the authenticated Controller operations POST command `performance.observation.record` to record attested, report-backed campaign data. This increment uses the existing queue/job interface and Controller API; no dedicated observation entry screen or live platform connector exists yet. Synthetic example:

```json
{
  "tenant": "gulf-wing-cohosting",
  "op": "performance.observation.record",
  "campaignId": "sample-campaign",
  "channel": "Facebook",
  "account": "sample-account",
  "startDate": "2026-12-01",
  "endDate": "2026-12-08",
  "observedAt": "2026-12-09T12:00:00Z",
  "source": "Export or ledger name",
  "reference": "Internal report reference",
  "currency": "USD",
  "verified": true,
  "revision": 0,
  "impressions": 1000,
  "clicks": 50,
  "leads": 10,
  "won": 2,
  "revenueCents": 40000,
  "spendCents": 5000,
  "directCostCents": 15000
}
```

Period boundaries are UTC, start inclusive and end exclusive. Submit a completed period with the actual subsequent observation timestamp. Unique leads and wins must refer to the same attributed cohort, not unrelated date-range counts. Use null for missing metrics rather than estimates. Enter USD amounts in integer cents. Direct cost excludes campaign spend. Overlap for a stable campaign/account/channel is blocked. Identical input is idempotent, and corrections require the current revision and newer observed evidence. Never put credentials, raw customer records or private receipts in source control.
5. Rerun the agent. Zero observations remain zero; unknown inputs and zero denominators produce null rates. ROAS divides attributed revenue by spend; attributed contribution subtracts both spend and direct cost; attributed cost ROI divides contribution by spend plus direct cost. These are attributed metrics, not company-wide profit. Comparisons only use adjacent equal-length periods for the same campaign/account/channel. No cross-campaign sums are produced because attribution can overlap.
6. Root and specialist output is internal, scoped suggestions; it never publishes, sends or authorizes spending. `performanceAnalyst` in the private Controller snapshot includes observations and calculated view. Job results omit raw source references and account labels and limit campaign rows to 50. The graph and wallpaper contain sanitized agent identity/state only.

## Release gates

Run `npm run test:operations` and `npm run typecheck` in a test checkout. New tests cover measurement calculations, dates and missing values, source revision and overlap, tenant separation, worker delegation and graph state. Existing tests cover shared graph and wallpaper export, job authorization and pause. Verify populated desktop/mobile screens and actual installed wallpaper before acceptance. No production merge, deployment, billing/ad connector, external communications or paid service approval is given by this checkpoint. All example data is fictional.
