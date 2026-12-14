// Filter an already loaded immutable receipt snapshot, not the source job state.
export function filterGulfWingReceipts<
  T extends { eventId: string; jobId: string; eventType: string },
>(events: readonly T[], query: string, receiptType: string): T[] {
  const search = query.trim().toLowerCase();
  return events.filter(
    ({ eventId, jobId, eventType }) =>
      (!receiptType || eventType === receiptType) &&
      (!search ||
        eventId.toLowerCase().includes(search) ||
        jobId.toLowerCase().includes(search)),
  );
}
