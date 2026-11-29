import { inspectReaOfflineSource } from "./rea-offline-inspection";
export async function conversationOfflineSource(
  intent: { url: string } | { help: true },
  signal: AbortSignal,
  inspect = inspectReaOfflineSource,
) {
  signal.throwIfAborted();
  const base = {
    engine: "Nexus offline REA source inspection",
    sources: [],
    warnings: [],
    resetHistory: true,
    clearRecordReferences: true,
    routing: {
      mode: "local",
      selected: [],
      reason:
        "Explicit fresh bounded source retrieval and isolated offline REA only; no owner context or model.",
    },
  };
  if ("help" in intent)
    return {
      ...base,
      answer:
        "Use ‘Inspect offline snapshot https://example.com/path’ with one exact named HTTPS URL, without credentials, query or fragment. This verifies REA, fetches fresh bounded source and inspects a sanitized local snapshot. It does not open the live site in a browser or contact a model.",
    };
  const result = await inspect(intent.url, signal);
  signal.throwIfAborted();
  return {
    ...base,
    pageObservation: result.page,
    offlineSnapshot: result.snapshot,
    answer: `REA inspected an inert offline source snapshot for ${result.snapshot.url}. Fresh captured source and projected evidence metadata are shown below. This is not a live rendered-site inspection or security audit; no model was contacted.`,
  };
}
