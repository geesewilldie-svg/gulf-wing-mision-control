import type { ReaBrowserObservation } from "./rea-readiness";
export function reaSessionExport(result: ReaBrowserObservation) {
  return {
    version: 1,
    kind: "nexus-rea-session-result",
    exportedAt: new Date().toISOString(),
    notice:
      "Historical metadata from an accepted fixed owned-browser diagnostic session. Not a current readiness check, general website inspection grant, independent evidence authentication or replacement for a saved receipt. No page capture, target endpoint, personal profile or account is included.",
    result: {
      runId: result.runId,
      receiptState: result.receiptState,
      startedAt: result.startedAt ?? null,
      finishedAt: result.finishedAt ?? null,
      reaVersion: result.reaVersion ?? null,
      nodeVersion: result.nodeVersion ?? null,
      evidenceId: result.evidenceId,
      evidenceSha256: result.evidenceSha256 ?? null,
      completeness: result.completeness,
    },
  };
}
