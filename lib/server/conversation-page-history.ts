import { readPageObservationHistory } from "./page-observation-history";
export async function conversationPageHistory(
  intent: "history" | "help",
  signal: AbortSignal,
  read = readPageObservationHistory,
) {
  signal.throwIfAborted();
  const base = {
    engine: "Nexus saved page observations",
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
        "Say ‘Show saved page observations’ to review completed-check metadata without contacting any website. Source bodies are not retained automatically, and history does not establish current site health.",
    };
  const pageHistory = await read(signal);
  signal.throwIfAborted();
  return {
    ...base,
    pageHistory,
    answer:
      pageHistory.state === "available"
        ? `Showing ${pageHistory.records.length} of ${pageHistory.validRecords} valid saved page observations; ${pageHistory.withheldRecords} withheld. These are historical metadata, not current website checks. No site or model was contacted.`
        : "Saved page-observation history is absent or unavailable. No site or model was contacted; existing records were preserved.",
  };
}
