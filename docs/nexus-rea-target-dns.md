# Explicit DNS-only target observation

After reviewing a target in **Connections → Models and tools**, click **Check target DNS**. This separate action sends only the normalized hostname to the Nexus server's configured DNS resolver. It makes no HTTP/HTTPS connection to the website and starts no browser, REA process/tool or model. Address-format review alone still makes no DNS request.

The same controller/same-origin endpoint accepts exactly `{ "action": "check-rea-target-dns", "url": "https://example.com/path" }`. It independently reruns the lexical target checks before any lookup. Caller DNS servers, IP overrides, options and execution fields reject. The resolver receives the ASCII hostname, not the URL path or private conversation context. An authorized API caller can request this explicit DNS observation directly; the initial UI review is not a stored authorization token.

## Observation contract

Both A and AAAA queries are observed in parallel through a fresh Node resolver using system configuration. ENODATA means that family is absent; NXDOMAIN, timeout, cancelled/unsupported responses and other failures do not produce a partially public success. Empty observations, more than 32 records per family/64 total, invalid family/address combinations and invalid TTL metadata remain unavailable. Duplicate equivalent addresses are normalized/deduplicated with the lowest reported TTL. Results are ephemeral observations, not DNSSEC authentication, reachability or ownership evidence.

The resolver requests a two-second timeout/one try, with a cooperative four-second cancellation timer. Request cancellation cancels pending queries; completed answers are discarded after cancellation. At most two checks run concurrently in a server process. No automatic application retry or public-resolver fallback is supplied. Resolver/OS/network behavior can have its own caching and operational effects; Nexus adds no persistent DNS observation store or execution grant.

The conservative address policy excludes IPv4 unspecified/private/shared/loopback/link-local, protocol/documentation/deprecated-transition/benchmark, multicast and reserved ranges. IPv6 must be in 2000::/3 and outside the blocked special-protocol 2001::/23, documentation 2001:db8::/32 and 3fff::/20, and 6to4 2002::/16 ranges. Mapped/translation, local, scoped and multicast addresses do not pass. This intentionally blocks some globally reachable special-purpose addresses and does not guarantee routing for every admitted address.

- **Public-only** means all observed addresses met this policy at the observation time. Public addresses and their reported TTLs are displayed.
- **Blocked** means at least one valid answer was outside the policy. All addresses are withheld, including any public answers in the same response; counts remain visible.
- **Unavailable** means a complete supported observation could not be established. It does not mean the site is absent or safe.

Raw resolver errors and private addresses are not returned. Every result remains `executionReady: false`. The client binds URL/origin/hostname to the selected target, rejects mismatches and clears old DNS results on another check, address edits, cancellation, access/section changes or an invalid response.

## Execution remains separate

This step never pins a connection or enables inspection. DNS can change after the check, and a browser can use a different resolver, follow redirects, open subresources or otherwise bypass an observational lookup. A later transport/browser gate must recheck and bind actual destination addresses and every allowed network request. Redirect/origin, subresource, lifetime, cleanup/evidence and receipt controls are still required. The visible snapshot cannot be reused as connection authority merely because its reported TTL has not elapsed.

Validation includes conservative IPv4/IPv6 classification, mixed results, partial failures, duplicate/TTL normalization, cancellation and admission, exact controller/origin/body guards, compiled rejection of unsafe hosts/caller resolvers, target-bound UI state and desktop/phone spacing. An owned local UDP DNS fixture exercises Node's actual A/AAAA codec with public-address answers; no target HTTP service is used. Public DNS, production connection pinning and native Windows resolver/browser acceptance are not established by those fixtures.


A separate [pinned HTTPS HEAD check](nexus-rea-target-https.md) is now implemented. It revalidates DNS and binds a single TLS connection itself; it does not reuse the displayed snapshot as authority. Full page/browser inspection and subresource controls remain unconnected.

## Bounded failure categories — November 29, 2026

Unavailable observations now include an optional known `failureReason`: resolver-refused, timeout, name-not-found, incomplete, no-addresses, unsupported or unavailable. These are synthesized from the resolver contract and bounded answer validation; no raw error strings, resolver addresses, internal query details or unknown error codes are returned. A partial A/AAAA result remains fully withheld. If multiple queries fail, refusal takes precedence over timeout, then name-not-found, then incomplete; notices say at least one query and do not claim that every family had the same failure. ENODATA remains the sole accepted absent-family result. Outer-deadline cancellation maps to timeout unless caller cancellation wins, which preserves its explicit cancelled result.

Source/offline results propagate the category and a safe description while preserving no-HTTPS-started DNS boundary reporting. No alternate resolver, system-lookup fallback, retry, address-policy relaxation or automatic inspection is introduced. A direct public example.com diagnostic in this environment observed ECONNREFUSED for both A and AAAA; this identifies the observed query outcome here, not the owner's Windows resolver health or a universal infrastructure cause.
