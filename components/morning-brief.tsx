"use client";

import { useEffect, useRef, useState } from "react";
import type { MorningBrief } from "@/lib/server/morning-brief";
import type { MorningDisplayStatus } from "@/lib/server/morning-brief-dismissal";

function seenKey(brief: MorningBrief) {
  return "nexus.morning.seen." + brief.timezone + "." + brief.date;
}

export default function MorningBriefNotice({
  disabled,
  voiceActive,
}: {
  disabled: boolean;
  voiceActive: boolean;
}) {
  const [view, setView] = useState<{
    brief: MorningBrief;
    display: MorningDisplayStatus | null;
  } | null>(null);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const checks = useRef(0);
  const dismissal = useRef<AbortController | null>(null);
  useEffect(() => {
    if (disabled) {
      setView(null);
      setMessage("");
      setSaving(false);
      return;
    }
    const abort = new AbortController();
    const check = async () => {
      if (document.visibilityState !== "visible" || dismissal.current) return;
      const id = ++checks.current;
      try {
        const response = await fetch("/api/sync/brief/morning", {
          method: "POST",
          signal: abort.signal,
        });
        const data = await response.json();
        if (abort.signal.aborted || id !== checks.current) return;
        if (!response.ok) {
          if ([401, 403].includes(response.status)) setView(null);
          throw Error(data.error);
        }
        const brief: MorningBrief | null = data.brief;
        const display: MorningDisplayStatus | null = data.display ?? null;
        let seen = false;
        if (brief) {
          try {
            seen = localStorage.getItem(seenKey(brief)) === "yes";
          } catch {}
        }
        setView(
          brief && !seen && !display?.dismissedAt ? { brief, display } : null,
        );
        setMessage("");
      } catch {
        if (!abort.signal.aborted && id === checks.current)
          setMessage("Morning brief unavailable. Check Daily brief settings.");
      }
    };
    void check();
    const timer = setInterval(check, 60_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      abort.abort();
      dismissal.current?.abort();
      dismissal.current = null;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [disabled]);

  async function dismissShared() {
    const display = view?.display;
    if (!display?.available || dismissal.current) return;
    const controller = new AbortController();
    dismissal.current = controller;
    checks.current++;
    setSaving(true);
    setMessage("");
    try {
      const response = await fetch("/api/sync/brief/morning/dismissal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ snapshotHash: display.snapshotHash }),
        signal: controller.signal,
      });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) {
        if ([401, 403].includes(response.status)) setView(null);
        throw Error(data.error || "Shared dismissal could not be verified.");
      }
      if (
        data.dismissal?.snapshotHash !== display.snapshotHash ||
        typeof data.dismissal.dismissedAt !== "string"
      )
        throw Error("Shared dismissal could not be verified.");
      setView(null);
      setMessage("Morning brief dismissed on paired controllers.");
    } catch (error) {
      if (!controller.signal.aborted)
        setMessage(
          error instanceof Error
            ? error.message
            : "Shared dismissal could not be verified.",
        );
    } finally {
      if (dismissal.current === controller) {
        dismissal.current = null;
        setSaving(false);
      }
    }
  }

  if (disabled || (!view && !message)) return null;
  return (
    <aside className="nexus-card" aria-label="Morning briefing">
      {message && <p role="status">{message}</p>}
      {view && (
        <>
          <h2>Your morning brief · {view.brief.date}</h2>
          <p>
            Saved snapshot · {view.brief.timezone}
            {view.brief.targetTime && <> · Target {view.brief.targetTime}</>}
            {view.brief.late && <> · Generated late</>}
          </p>
          {voiceActive && <p>Ask “read my morning brief” to hear it.</p>}
          {view.display?.available === false && (
            <p>Shared dismissal is unavailable.</p>
          )}
          <div className="nexus-actions">
            <button
              disabled={saving}
              onClick={() => {
                checks.current++;
                try {
                  localStorage.setItem(seenKey(view.brief), "yes");
                } catch {}
                setView(null);
                setMessage("");
              }}
            >
              Dismiss for today on this device
            </button>
            {view.display?.available && (
              <button disabled={saving} onClick={() => void dismissShared()}>
                {saving ? "Saving dismissal…" : "Dismiss on paired controllers"}
              </button>
            )}
          </div>
          <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {view.brief.text}
          </pre>
        </>
      )}
    </aside>
  );
}
