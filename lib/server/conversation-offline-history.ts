import { readReaOfflineHistory } from "./rea-offline-history";
export async function conversationOfflineHistory(
  intent: "history" | "help",
  signal: AbortSignal,
  read = readReaOfflineHistory,
) {
  signal.throwIfAborted();
  const base = {
    engine: "Nexus saved offline REA inspections",
    sources: [],
    warnings: [],
    resetHistory: true,
    clearRecordReferences: true,
    routing: {
      mode: "local",
      selected: [],
      reason: "Saved metadata only; no website, browser, REA or model request.",
    },
  };
  if (intent === "help")
    return {
      ...base,
      answer:
        "Say ‘Show saved offline REA inspections’ to review completed-check metadata without contacting any website. Source bodies are not retained automatically, and history does not establish current site health.",
    };
  const offlineHistory = await read(signal);
  signal.throwIfAborted();
  return {
    ...base,
    offlineHistory,
    answer:
      offlineHistory.state === "available"
        ? `Showing ${offlineHistory.records.length} of ${offlineHistory.validRecords} valid saved offline REA inspections; ${offlineHistory.withheldRecords} withheld. These are historical metadata, not current website checks. No site or model was contacted.`
        : "Saved offline REA history is absent or unavailable. No site or model was contacted; existing records were preserved.",
  };
}
