# Explicit DNS-pinned HTTPS header observation

After target review and a public-only DNS observation, **Check target HTTPS headers** makes a separate explicit network request. It resolves the target again rather than trusting the visible DNS snapshot, requires a complete public-only result and selects one address (IPv4 preferred). It makes at most one anonymous `HEAD` request on port 443. There is no automatic retry, address fallback, cookie jar, authorization, referer, page-body processing, browser, REA tool or model request.

The controller/same-origin endpoint accepts exactly `{ "action": "check-rea-target-https", "url": "https://example.com/path" }` within the existing body limit. URL restrictions are revalidated. Caller headers, resolvers, IP/port overrides, TLS options and execution fields reject. An authorized direct API caller can request the action without a stored UI-review token; the service still performs fresh URL/DNS/transport checks itself.

## Fixed connection contract

The Node HTTPS client uses a fresh single-socket agent with keep-alive, TLS session caching and proxy variables disabled, plus a fixed lookup callback returning only the selected validated address. No second system DNS lookup or alternate address is permitted. The original ASCII hostname is retained for SNI, certificate-name verification and HTTP Host. Normal trust-chain validation and TLS 1.2 or newer are required; no custom CA or TLS bypass is accepted by the API.

The request is not ended/flushed until the TLS secure-connect event establishes an authorized socket whose actual remote address matches the selected public address. An untrusted certificate or mismatched/private peer stops before HTTP transmission. The peer is checked again before accepting response metadata. A changed DNS record cannot redirect this individual connection through another lookup. Proxy/alternate destinations that do not match the selected peer are not accepted.

Requests use fixed method/path/headers: HEAD, the reviewed normalized path, Host, Accept, a Nexus target-check user agent and Connection: close. Incoming headers are bounded to 8 KiB and fifty fields, interim responses are limited, upgrades are refused and the response/request are destroyed after metadata projection. No body listener, parser, download or persistence is added. This bounds application processing, not all unsolicited bytes that a peer/network may transmit.

The combined check has a cooperative ten-second deadline including DNS, a four-second socket inactivity timeout and at most two simultaneous HTTPS checks per server process. Caller cancellation destroys the request. An endpoint may already have received its HEAD when cancellation, timeout or response acceptance fails; no retry or successful observation is inferred from that uncertainty.

## Result interpretation

**Headers observed** means this request's TLS/peer checks and final header projection were accepted. The projection includes status, bounded declared content type, safe integer declared content length (or unknown), selected public address and observation time. It excludes raw headers, cookies, redirect locations, certificate/private error details and body content. Declared length/type do not prove actual content or site health.

Every 3xx status is **redirect refused**. No Location is followed or passed to DNS/browser processing, including same-origin redirects. **Blocked** means fresh DNS did not meet the address policy; **unavailable** means a complete accepted DNS/TLS/header observation was not established. Raw transport errors are sanitized. All states retain `executionReady: false`: this header probe does not enable page-body or browser/subresource inspection, prove ownership or create a durable tool receipt/grant.

The client binds the response URL/origin/hostname to the selected target, validates its metadata shape and clears stale observations on new checks, edits, cancellation, section/access changes or invalid responses. Results are session-only. A new explicit request can repeat the check; there is no exactly-once guarantee or automatic reconciliation.

## Validation and remaining work

Tests assert fixed request options/headers, selected-address lookup, original-host certificate checking, TLS/peer-before-end ordering, no HTTP transmission for wrong/untrusted peers, fresh DNS per request, one attempt and no redirect follow-up, context/header exclusion, request admission and cancellation after an attempted send. An owned TLS fixture exercises actual trust-chain refusal and trusted-but-wrong-peer refusal before any HEAD reaches its HTTP handler. Compiled endpoint tests reject unsafe targets/caller TLS overrides and enforce controller/origin gates; desktop/phone flows cover explicit results and stale-state clearing.

Successful public-site TLS/HEAD access and native Windows trust/resolver behavior have not been established by these mocks/owned fixtures. The pinned HEAD implementation is not a browser traffic gate. Full caller-site REA still needs bounded page access, enforced redirect/origin/subresource/network rules, owned profile/target management and evidence/cleanup/durable receipt acceptance. Existing owned-loopback diagnostics remain separate.
