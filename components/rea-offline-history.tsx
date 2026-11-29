"use client";
import { useEffect, useRef, useState } from "react";
import type { ReaOfflineHistory as History } from "@/lib/rea-offline-inspection";
import ReaOfflineResult from "./rea-offline-result";
export default function ReaOfflineHistory({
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
  async function read() {
    if (!enabled || busy) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setData(null);
    setError("");
    try {
      const response = await fetch("/api/sync/rea/target/offline-history", {
        signal: controller.signal,
      });
      const value = await response.json();
      if (controller.signal.aborted) return;
      if (
        !response.ok ||
        !Array.isArray(value.records) ||
        value.records.length > 20
      )
        throw Error();
      setData(value);
    } catch {
      if (!controller.signal.aborted)
        setError("Saved offline REA metadata is unavailable.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <section aria-label="Saved offline REA inspections">
      <h4>Saved offline REA inspections</h4>
      <p>
        Historical metadata only. Reading it starts no website, REA, browser or
        model request.
      </p>
      <div className="nexus-actions">
        <button disabled={!enabled || busy} onClick={() => void read()}>
          {busy
            ? "Reading offline REA records…"
            : "Show saved offline REA inspections"}
        </button>
      </div>
      {error && <p role="status">{error}</p>}
      {data && (
        <>
          <p>{data.notice}</p>
          <p>
            {data.validRecords} valid · {data.withheldRecords} withheld ·{" "}
            {data.occupiedSlots}/{data.capacity} slots used. Latest{" "}
            {data.records.length} shown.
          </p>
          {data.records.map((record) => (
            <article key={record.runId} className="nexus-card">
              <p style={{ overflowWrap: "anywhere" }}>
                Saved run: {record.runId}
              </p>
              <ReaOfflineResult snapshot={record} enabled={enabled && !busy} />
            </article>
          ))}
        </>
      )}
    </section>
  );
}
