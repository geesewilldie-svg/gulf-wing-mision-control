"use client";
import { isBriefTime } from "@/lib/daily-brief";
import { useEffect, useRef, useState } from "react";
import type { MorningBrief } from "@/lib/server/morning-brief";
export default function SavedMorningBrief({
  disabled,
  timezone,
}: {
  disabled: boolean;
  timezone: string;
}) {
  const [date, setDate] = useState(""),
    [zone, setZone] = useState(timezone),
    [brief, setBrief] = useState<MorningBrief | null>(null),
    [dismissedAt, setDismissedAt] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const pending = useRef<AbortController | null>(null);
  function clear() {
    pending.current?.abort();
    pending.current = null;
    setBrief(null);
    setDismissedAt(null);
    setBusy(false);
    setMessage("");
  }
  useEffect(() => {
    clear();
    setZone(timezone);
    try {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: timezone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(new Date());
      const part = (name: string) => parts.find((p) => p.type === name)?.value;
      setDate(`${part("year")}-${part("month")}-${part("day")}`);
    } catch {
      setDate("");
    }
  }, [timezone]);
  useEffect(() => {
    if (disabled) clear();
  }, [disabled]);
  useEffect(() => () => pending.current?.abort(), []);
  async function read() {
    if (disabled || busy) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setBrief(null);
    setDismissedAt(null);
    setMessage("");
    const selected = { date, timezone: zone };
    try {
      const res = await fetch(
        "/api/sync/brief/morning/snapshot?" + new URLSearchParams(selected),
        { signal: controller.signal },
      );
      const data = await res.json();
      if (controller.signal.aborted) return;
      if (!res.ok) throw Error(data.error || "Saved brief unavailable.");
      if (data.brief === null) {
        setMessage(
          "No dated snapshot was found for that date and timezone. No brief was generated.",
        );
        return;
      }
      const b = data.brief;
      if (
        b?.version !== 1 ||
        b.date !== selected.date ||
        b.timezone !== selected.timezone ||
        typeof b.text !== "string" ||
        b.text.length > 250000 ||
        typeof b.generatedAt !== "string" ||
        (b.targetTime !== undefined && !isBriefTime(b.targetTime)) ||
        typeof b.late !== "boolean" ||
        !Array.isArray(b.sources) ||
        b.sources.length > 100 ||
        b.sources.some((s: unknown) => typeof s !== "string" || s.length > 500)
      )
        throw Error("The saved brief response is unsupported.");
      setBrief(b);
      const receiptTime = data.display?.dismissedAt;
      if (
        typeof receiptTime === "string" &&
        Number.isFinite(Date.parse(receiptTime))
      )
        setDismissedAt(receiptTime);
    } catch (error) {
      if (!controller.signal.aborted) setMessage((error as Error).message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <section className="nexus-card" aria-label="Review a saved morning brief">
      <h3>Review a saved morning brief</h3>
      <p>
        Open an existing date and timezone snapshot. This reads local saved text
        without regenerating it, refreshing Calendar, speaking it or changing
        daily acknowledgement.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void read();
        }}
        style={{ display: "grid", gap: "var(--nexus-space-4, 16px)" }}
      >
        <label style={{ display: "grid", gap: "var(--nexus-space-2, 8px)" }}>
          Snapshot date
          <input
            aria-label="Saved morning brief date"
            type="date"
            value={date}
            disabled={disabled}
            onChange={(event) => {
              clear();
              setDate(event.target.value);
            }}
            required
          />
        </label>
        <label style={{ display: "grid", gap: "var(--nexus-space-2, 8px)" }}>
          Snapshot timezone
          <input
            aria-label="Saved morning brief timezone"
            value={zone}
            maxLength={100}
            disabled={disabled}
            onChange={(event) => {
              clear();
              setZone(event.target.value);
            }}
            required
          />
        </label>
        <div className="nexus-actions">
          <button disabled={disabled || busy || !date || !zone}>
            {busy ? "Reading saved brief…" : "Open saved morning brief"}
          </button>
          <button type="button" onClick={clear}>
            Clear saved brief view
          </button>
        </div>
      </form>
      {message && <p role="status">{message}</p>}
      {brief && (
        <section aria-label="Saved morning brief snapshot">
          <h4>Saved snapshot · {brief.date}</h4>
          <p style={{ overflowWrap: "anywhere" }}>
            {brief.timezone}
            {brief.targetTime && <> · Target {brief.targetTime}</>}
            {" · Generated "}
            {brief.generatedAt} ·{" "}
            {brief.late ? "Generated late" : "Generated on schedule"}
          </p>
          <p>Historical snapshot, not current task or calendar verification.</p>
          {dismissedAt && (
            <p>
              Dismissed on paired controllers ·{" "}
              <time dateTime={dismissedAt}>
                {new Intl.DateTimeFormat(undefined, {
                  timeZone: brief.timezone,
                  dateStyle: "medium",
                  timeStyle: "short",
                }).format(new Date(dismissedAt))}
              </time>
            </p>
          )}

          <label style={{ display: "grid", gap: "var(--nexus-space-2, 8px)" }}>
            Saved brief text
            <textarea
              aria-label="Saved morning brief text"
              value={brief.text}
              readOnly
              rows={12}
              style={{ width: "100%", minWidth: 0, boxSizing: "border-box" }}
            />
          </label>
          <ul>
            {brief.sources.map((source, index) => (
              <li key={index} style={{ overflowWrap: "anywhere" }}>
                {source}
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}
