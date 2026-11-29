"use client";
import { useState } from "react";
import type { ReaOfflineInspection } from "@/lib/rea-offline-inspection";
import { reaOfflineExport } from "@/lib/rea-offline-export";
export default function ReaOfflineResult({
  snapshot,
  enabled = true,
}: {
  snapshot: ReaOfflineInspection;
  enabled?: boolean;
}) {
  const [error, setError] = useState("");
  function download() {
    if (!enabled) return;
    let url: string | undefined;
    setError("");
    try {
      url = URL.createObjectURL(
        new Blob([JSON.stringify(reaOfflineExport(snapshot), null, 2)], {
          type: "application/json",
        }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = "nexus-rea-offline-source-observation.json";
      link.click();
    } catch {
      setError(
        "The browser could not prepare the offline metadata download. The displayed result remains available.",
      );
    } finally {
      if (url) {
        const created = url;
        setTimeout(() => URL.revokeObjectURL(created), 1000);
      }
    }
  }
  return (
    <section aria-label="REA offline snapshot result">
      <h4>Offline source snapshot inspected</h4>
      <p>{snapshot.notice}</p>
      {snapshot.receiptState && (
        <p>
          Metadata receipt:{" "}
          {snapshot.receiptState === "saved"
            ? "Saved locally"
            : "Save pending or unconfirmed; do not repeat inspection just to save it"}
          .
        </p>
      )}
      <p style={{ overflowWrap: "anywhere" }}>Target: {snapshot.url}</p>
      <p>
        Source checked {snapshot.sourceCheckedAt} · Completed{" "}
        {snapshot.completedAt}
      </p>
      <p>
        {snapshot.fragmentBytes} fragment bytes ·{" "}
        {snapshot.truncated ? "Truncated snapshot" : "Within snapshot limits"} ·
        Capture: {snapshot.completeness}
      </p>
      <p style={{ overflowWrap: "anywhere" }}>
        Evidence: {snapshot.evidenceId}
      </p>
      <p style={{ overflowWrap: "anywhere" }}>
        Source SHA-256: {snapshot.sourceSha256}
      </p>
      <p>
        Save this session’s metadata without its page body. Target paths may be
        private; review before sharing. This is an editable export, not a signed
        receipt.
      </p>
      <div className="nexus-actions">
        <button disabled={!enabled} onClick={download}>
          Download offline REA metadata
        </button>
      </div>
      {error && <p role="status">{error}</p>}
    </section>
  );
}
