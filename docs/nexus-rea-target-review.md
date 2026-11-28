# Website inspection target review

**Connections → Models and tools → Website inspection target review** is the first target-selection prerequisite for a future REA website workflow. Enter one HTTPS address and click **Review website target**. The result displays its normalized full address, origin and ASCII hostname as plain text. It does not create a clickable/opening request or authorize a site inspection.

The current profile accepts a named host on the default HTTPS port and a bounded path. It rejects embedded credentials, query parameters (including empty query delimiters), fragments, custom ports, IP literals and alternate numeric-IP forms, single-label hosts, local/reserved suffixes, ambiguous slash/backslash input, controls/whitespace, trailing hostname dots and excessive lengths. Canonicalization makes host case, default port, IDN ASCII form and path normalization explicit; it does not remove query tokens or silently broaden scope. An encoded question mark within a path remains path data.

These are lexical checks, not DNS or ownership checks. An accepted-looking hostname can still resolve to a private address, change resolution, redirect elsewhere or load unsafe subresources. Every result carries `executionReady: false` and explicitly states that website inspection execution is not connected. No browser, REA process/tool, model, network fetch or DNS lookup is started. No grant, receipt, local setting, model context or durable target record is created.

The controller-only same-origin `POST /api/sync/rea/target` accepts exactly `{ "action": "review-rea-target", "url": "https://example.com/path" }` within 4000 body bytes. The normalized URL is limited to 2000 code units and its path to 1000. Unsupported fields/actions reject; raw credentials, query strings and malformed URLs are never echoed in an error. The endpoint revalidates independently of the browser and performs no target effects.

The client validates the returned canonical URL/origin/hostname/path against the submitted address and refuses mismatches. Edits, clear, cancelled requests, access loss, leaving Models and tools or main-tab navigation discard the old result and abort pending work. There is no automatic submission, persistence, URL prefetch or external-provider handoff. The shared 16px form/8px label/action-row spacing and touch targets apply on desktop and phone.

## Remaining execution gate

A later adapter must bind a fresh exact reviewed target to the actual execution, verify all resolved addresses at the network boundary, restrict redirects/origins and browser requests/subresources, own the temporary profile/endpoint, apply resource/time limits, and preserve cancellation/cleanup/evidence/receipt semantics. Public hostname syntax alone must never enable network or browser execution. Existing fixed owned-loopback diagnostics retain their separate contract and are not repurposed for caller URLs by this review.

Validation covers canonical HTTPS/IDN/path display, rejected URL classes and size limits, controller/origin/exact-body guards, zero network calls/settings writes, the compiled production endpoint, returned-target mismatch rejection, stale/denied/section-change clearing and populated desktop/phone spacing. These checks establish format review only, not a working public-site inspection adapter or native host acceptance.


A separate explicit **Check target DNS** action is now available after review. It observes both address families through the server resolver with conservative address checks and no target HTTP/browser/REA request. The original format-review action still does no DNS lookup. Public-only snapshots remain observations with execution unavailable; transport/redirect/browser enforcement is pending. See [target DNS contract](nexus-rea-target-dns.md).


After a public-only DNS observation, the separate **Check target HTTPS headers** action can perform one freshly resolved, pinned, TLS-verified anonymous HEAD request. It refuses redirects and does not process a page body or start REA/browser inspection. See [HTTPS header contract](nexus-rea-target-https.md).
