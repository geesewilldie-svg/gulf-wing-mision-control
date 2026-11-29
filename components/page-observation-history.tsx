"use client";
import { pageHistoryExport } from "@/lib/page-history-export";
import { useEffect, useRef, useState } from "react";
import type { PageObservationHistory as History } from "@/lib/page-observation-history";
export default function PageObservationHistory({
  enabled,
  initialResult,
}: {
  enabled: boolean;
  initialResult?: History;
}) {
  const [data, setData] = useState<History | null>(initialResult || null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!enabled) {
      pending.current?.abort();
      setData(null);
      setBusy(false);
      setError("");
    }
  }, [enabled]);
  useEffect(() => () => pending.current?.abort(), []);
  function download() {
    if (!enabled || busy || !data) return;
    let objectUrl: string | undefined;
    try {
      objectUrl = URL.createObjectURL(
        new Blob([JSON.stringify(pageHistoryExport(data), null, 2)], {
          type: "application/json",
        }),
      );
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = "nexus-page-observation-history.json";
      link.click();
    } catch {
      setError(
        "The browser could not prepare the history download. Displayed metadata remains available.",
      );
    } finally {
      if (objectUrl) {
        const created = objectUrl;
        setTimeout(() => URL.revokeObjectURL(created), 1000);
      }
    }
  }
  async function read() {
    if (!enabled || busy) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setData(null);
    setError("");
    try {
      const res = await fetch("/api/sync/rea/target/history", {
        signal: controller.signal,
      });
      const value = await res.json();
      if (controller.signal.aborted) return;
      if (!res.ok || !Array.isArray(value.records) || value.records.length > 20)
        throw Error();
      setData(value);
    } catch {
      if (!controller.signal.aborted)
        setError("Saved page observations are unavailable.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <section aria-label="Saved page observation metadata">
      <h4>Saved page observations</h4>
      <p>
        Completed checks retain target, time, size and source fingerprint only.
        No page body is saved automatically. History does not contact any
        website.
      </p>
      <div className="nexus-actions">
        <button disabled={!enabled || busy} onClick={() => void read()}>
          {busy
            ? "Reading saved observations…"
            : "Show saved page observations"}
        </button>
        {data && (
          <button disabled={!enabled || busy} onClick={download}>
            Download page history metadata
          </button>
        )}
      </div>
      {error && <p role="status">{error}</p>}
      {data && (
        <>
          <p>{data.notice}</p>
          <p>
            {data.validRecords} valid · {data.withheldRecords} withheld ·{" "}
            {data.occupiedSlots}/{data.capacity} slots used. Showing up to{" "}
            {data.pageLimit} latest records.
          </p>
          {data.records.map((record) => (
            <article key={record.runId} className="nexus-card">
              <p style={{ overflowWrap: "anywhere" }}>{record.url}</p>
              <p>
                {record.finishedAt} · {record.bytes} bytes · {record.mediaType}
              </p>
              <p style={{ overflowWrap: "anywhere" }}>
                Source SHA-256: {record.sourceSha256}
              </p>
              <p style={{ overflowWrap: "anywhere" }}>Run: {record.runId}</p>
            </article>
          ))}
        </>
      )}
    </section>
  );
}
