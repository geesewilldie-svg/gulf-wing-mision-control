import type { PageObservationHistory } from "./page-observation-history";
export function pageHistoryExport(history: PageObservationHistory) {
  return {
    format: "nexus-page-observation-history",
    version: 1,
    exportedAt: new Date().toISOString(),
    readAt: history.readAt,
    state: history.state,
    validRecords: history.validRecords,
    withheldRecords: history.withheldRecords,
    occupiedSlots: history.occupiedSlots,
    capacity: history.capacity,
    pageLimit: history.pageLimit,
    records: history.records.map(
      ({ runId, url, finishedAt, bytes, mediaType, sourceSha256 }) => ({
        runId,
        url,
        finishedAt,
        bytes,
        mediaType,
        sourceSha256,
      }),
    ),
    limitations:
      "Latest bounded local metadata snapshot only, not all history or a signed integrity/current-health proof. No source bodies are included. Target paths may be private; review before sharing.",
  };
}
