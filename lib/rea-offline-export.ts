import type { ReaOfflineInspection } from "./rea-offline-inspection";
export function reaOfflineExport(value: ReaOfflineInspection) {
  return {
    format: "nexus-rea-offline-source-observation",
    version: 1,
    runId: value.runId,
    receiptState: value.receiptState,
    exportedAt: new Date().toISOString(),
    url: value.url,
    completedAt: value.completedAt,
    sourceCheckedAt: value.sourceCheckedAt,
    sourceSha256: value.sourceSha256,
    fragmentSha256: value.fragmentSha256,
    fragmentBytes: value.fragmentBytes,
    truncated: value.truncated,
    evidenceId: value.evidenceId,
    evidenceSha256: value.evidenceSha256,
    completeness: value.completeness,
    executionReady: false,
    limitations:
      "Editable unsigned session metadata only. No source body or raw REA artifacts included. Offline sanitized-source inspection is not live rendering, site-health verification or a security audit. Target paths may be private; review before sharing. This download does not repair or create a server receipt.",
  };
}
