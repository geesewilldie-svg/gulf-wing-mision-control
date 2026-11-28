"use client";
import { useEffect, useRef, useState } from "react";
import {
  reviewReaTarget,
  type ReaTargetReview as Review,
} from "@/lib/rea-target-review";
export default function ReaTargetReview({ enabled }: { enabled: boolean }) {
  const [url, setUrl] = useState(""),
    [result, setResult] = useState<Review | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const pending = useRef<AbortController | null>(null);
  function clear() {
    pending.current?.abort();
    pending.current = null;
    setResult(null);
    setBusy(false);
    setMessage("");
  }
  useEffect(() => {
    if (!enabled) {
      clear();
      setUrl("");
    }
  }, [enabled]);
  useEffect(() => () => pending.current?.abort(), []);
  async function review() {
    if (!enabled || busy) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setResult(null);
    setMessage("");
    try {
      const expected = reviewReaTarget(url);
      const response = await fetch("/api/sync/rea/target", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "review-rea-target", url }),
        signal: controller.signal,
      });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) throw Error(data.error || "Target review unavailable.");
      if (
        data.version !== 1 ||
        data.executionReady !== false ||
        typeof data.url !== "string" ||
        typeof data.origin !== "string" ||
        data.url !== expected.url ||
        data.origin !== expected.origin ||
        data.hostname !== expected.hostname ||
        data.pathname !== expected.pathname
      )
        throw Error("Target review response is unsupported.");
      setResult(data);
    } catch (error) {
      if (!controller.signal.aborted) setMessage((error as Error).message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <details className="nexus-card">
      <summary>Website inspection target review</summary>
      <p>
        Review an exact HTTPS address for the upcoming website-inspection
        workflow. This step does not open or inspect it.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void review();
        }}
        style={{ display: "grid", gap: "var(--nexus-space-4, 16px)" }}
      >
        <label style={{ display: "grid", gap: "var(--nexus-space-2, 8px)" }}>
          Website address
          <input
            aria-label="REA website target"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            maxLength={2000}
            value={url}
            disabled={!enabled}
            onChange={(event) => {
              clear();
              setUrl(event.target.value);
            }}
            placeholder="https://example.com/"
          />
        </label>
        <p>
          Use a named website on HTTPS with no credentials, query parameters or
          fragment. Site ownership and public reachability are not verified
          here.
        </p>
        <div className="nexus-actions">
          <button disabled={!enabled || busy || !url}>
            Review website target
          </button>
          {busy && (
            <button
              type="button"
              onClick={() => {
                clear();
                setMessage("Target review cancelled.");
              }}
            >
              Cancel target review
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              clear();
              setUrl("");
            }}
            disabled={!url && !result}
          >
            Clear target
          </button>
        </div>
      </form>
      {!enabled && (
        <p>Open Models and tools with controller access to review a target.</p>
      )}
      {busy && <p role="status">Reviewing address format locally…</p>}
      {message && <p role="status">{message}</p>}
      {result && (
        <section aria-label="Reviewed REA website target">
          <h4>Reviewed address — inspection not connected</h4>
          <p style={{ overflowWrap: "anywhere" }}>Address: {result.url}</p>
          <p style={{ overflowWrap: "anywhere" }}>Origin: {result.origin}</p>
          <p style={{ overflowWrap: "anywhere" }}>
            ASCII host: {result.hostname}
          </p>
          <p>Reviewed {result.reviewedAt}</p>
          <p>{result.notice}</p>
        </section>
      )}
    </details>
  );
}
