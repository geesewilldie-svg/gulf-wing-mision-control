# Nexus AI / REA controller handoff

The assistant's source inspection POST uses `/api/sync/nexus/rea/reconstruct`. The browser's existing controller session cookie is scoped to `/api/sync`; a route outside that prefix cannot receive it. The route was moved instead of broadening the cookie. Anonymous, display-only, and cross-origin requests are still refused. Do not add a duplicate public endpoint.

The regression checks in `tests/nexus-rea-assistant.spec.ts` exercise the actual route's access checks and the mounted panel with a synthetic response. They do not call a public target or enable generation, execution, or deployment.

For the other workspace: bring this patch into your separate branch after reviewing it, rather than editing the same branch concurrently. Keep the JARVIS runtime and its licensing review separate. No shared source branch or `main` is changed by this handoff.

The bridge enforces requested inspection deadlines up to 60 seconds, while preserving the existing cancellation and clean-up checks. The owned HTML fixture in `tests/nexus-rea-handoff.spec.ts` exercises the controller handler, sanitizer, evidence mapping, and receipt handoff with stubbed network and browser operations. No live site or external provider is contacted.
