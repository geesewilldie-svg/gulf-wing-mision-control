/** Fixed owned-fixture policy only; this is not a public-site/network sandbox. */
export function ownedFixtureRequestGate(expectedUrl: string) {
  let documentAllowed = false;
  return (event: {
    request?: { url?: unknown; method?: unknown };
    resourceType?: unknown;
  }) => {
    if (
      documentAllowed ||
      event.resourceType !== "Document" ||
      event.request?.method !== "GET" ||
      event.request.url !== expectedUrl
    )
      return false;
    documentAllowed = true;
    return true;
  };
}
