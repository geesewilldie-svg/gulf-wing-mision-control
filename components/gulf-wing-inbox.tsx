"use client";
import { useEffect, useRef, useState } from "react";
import type { loadGulfWingInbox } from "@/lib/server/gulf-wing-inbox-view";
type Inbox = Awaited<ReturnType<typeof loadGulfWingInbox>>;
export default function GulfWingInbox({ disabled }: { disabled: boolean }) {
  const [inbox, setInbox] = useState<Inbox | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  function clear() {
    pending.current?.abort();
    pending.current = null;
    setInbox(null);
    setError("");
    setBusy(false);
  }
  useEffect(() => {
    if (disabled) clear();
  }, [disabled]);
  useEffect(() => () => pending.current?.abort(), []);
  async function read() {
    if (disabled || busy) return;
    clear();
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    try {
      const res = await fetch("/api/sync/business/inbox", {
        method: "POST",
        signal: controller.signal,
      });
      const data = await res.json();
      if (controller.signal.aborted) return;
      if (!res.ok) throw Error(data.error || "Company inbox unavailable.");
      setInbox(data);
    } catch (e) {
      if (!controller.signal.aborted) setError((e as Error).message);
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <section
      className="nexus-card"
      aria-label="Employee app event inbox"
      style={{ display: "grid", gap: "var(--nexus-space-4)" }}
    >
      <h3>Employee app event inbox</h3>
      <p>
        Review the latest 200 received job events. The employee app owns the job
        records; these historical receipts do not change assignments or verify
        current job status.
      </p>
      <div className="nexus-actions">
        <button disabled={disabled || busy} onClick={read}>
          {busy ? "Reading inbox…" : "Read employee app inbox"}
        </button>
        <button
          disabled={disabled || (!inbox && !busy && !error)}
          onClick={clear}
        >
          Clear inbox view
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {inbox && (
        <div
          style={{
            display: "grid",
            gap: "var(--nexus-space-4)",
            minWidth: 0,
            overflowWrap: "anywhere",
          }}
        >
          <p>
            Company: {inbox.companyId} ·{" "}
            {inbox.source === "remote" ? "Cloud receiver" : "This Nexus host"} ·
            Read at {inbox.checkedAt}
          </p>
          {!inbox.events.length && (
            <p>
              No received events for this company. This does not establish
              sender connectivity.
            </p>
          )}
          {inbox.events.map((event) => (
            <article
              className="nexus-card"
              key={event.eventId}
              style={{ display: "grid", gap: "var(--nexus-space-2)" }}
            >
              <strong>{event.eventType}</strong>
              <p>Job: {event.jobId}</p>
              <p>Event: {event.eventId}</p>
              <p>Occurred: {event.occurredAt}</p>
              <p>Received: {event.receivedAt}</p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
