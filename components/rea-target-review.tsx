"use client";
import type { ReaTargetHttps } from "@/lib/rea-target-https";
import type { ReaTargetDns } from "@/lib/rea-target-dns";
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
  const [https, setHttps] = useState<ReaTargetHttps | null>(null);
  const [dns, setDns] = useState<ReaTargetDns | null>(null);
  const [operation, setOperation] = useState<"review" | "dns" | "https">(
    "review",
  );
  const pending = useRef<AbortController | null>(null);
  function clear() {
    pending.current?.abort();
    pending.current = null;
    setResult(null);
    setDns(null);
    setHttps(null);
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
    setOperation("review");
    setDns(null);
    setHttps(null);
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
  async function checkDns() {
    if (!enabled || busy || !result) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setOperation("dns");
    setDns(null);
    setHttps(null);
    setMessage("");
    try {
      const expected = reviewReaTarget(url);
      const response = await fetch("/api/sync/rea/target", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "check-rea-target-dns",
          url: result.url,
        }),
        signal: controller.signal,
      });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok)
        throw Error(data.error || "Target DNS check unavailable.");
      if (
        data.version !== 1 ||
        data.executionReady !== false ||
        data.url !== expected.url ||
        data.origin !== expected.origin ||
        data.hostname !== expected.hostname ||
        !["public-only", "blocked", "unavailable"].includes(data.state) ||
        !Array.isArray(data.addresses) ||
        data.addresses.length > 64
      )
        throw Error("Target DNS response is unsupported.");
      setDns(data);
    } catch (error) {
      if (!controller.signal.aborted) {
        setResult(null);
        setDns(null);
        setHttps(null);
        setMessage((error as Error).message);
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  async function checkHttps() {
    if (!enabled || busy || !result || dns?.state !== "public-only") return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setOperation("https");
    setHttps(null);
    setMessage("");
    try {
      const expected = reviewReaTarget(url);
      const response = await fetch("/api/sync/rea/target", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "check-rea-target-https",
          url: result.url,
        }),
        signal: controller.signal,
      });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok)
        throw Error(data.error || "Target HTTPS check unavailable.");
      if (
        data.version !== 1 ||
        data.executionReady !== false ||
        data.url !== expected.url ||
        data.origin !== expected.origin ||
        data.hostname !== expected.hostname ||
        typeof data.checkedAt !== "string" ||
        typeof data.notice !== "string" ||
        data.notice.length > 2000 ||
        !(
          data.status === null ||
          (Number.isInteger(data.status) &&
            data.status >= 200 &&
            data.status <= 599)
        ) ||
        !(
          data.contentType === null ||
          (typeof data.contentType === "string" &&
            data.contentType.length <= 200)
        ) ||
        !(
          data.contentLength === null ||
          (Number.isSafeInteger(data.contentLength) && data.contentLength >= 0)
        ) ||
        ![
          "headers-observed",
          "redirect-refused",
          "blocked",
          "unavailable",
        ].includes(data.state)
      )
        throw Error("Target HTTPS response is unsupported.");
      setHttps(data);
    } catch (error) {
      if (!controller.signal.aborted) {
        setResult(null);
        setDns(null);
        setHttps(null);
        setMessage((error as Error).message);
      }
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
      {busy && (
        <p role="status">
          {operation === "https"
            ? "Checking one pinned HTTPS endpoint…"
            : operation === "dns"
              ? "Checking server DNS only…"
              : "Reviewing address format locally…"}
        </p>
      )}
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
          <p>
            A separate DNS check sends only this hostname to the Nexus server's
            configured DNS resolver. It does not connect to the website or start
            REA.
          </p>
          <div className="nexus-actions">
            <button disabled={busy || !enabled} onClick={() => void checkDns()}>
              Check target DNS
            </button>
          </div>
          {dns && (
            <section aria-label="REA target DNS observation">
              <h4>
                {dns.state === "public-only"
                  ? "Public-only DNS observation"
                  : dns.state === "blocked"
                    ? "DNS target blocked"
                    : "DNS observation unavailable"}
              </h4>
              <p>
                {dns.answerCount} distinct answers · {dns.blockedAnswers}{" "}
                outside the public-address profile · Checked {dns.checkedAt}
              </p>
              <p>{dns.notice}</p>
              {dns.addresses.length > 0 && (
                <ul>
                  {dns.addresses.map((item) => (
                    <li
                      key={item.family + item.address}
                      style={{ overflowWrap: "anywhere" }}
                    >
                      IPv{item.family}: {item.address} · Reported TTL {item.ttl}
                      s
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
          {dns?.state === "public-only" && (
            <>
              <p>
                The HTTPS check resolves DNS again, then sends one TLS-verified
                HEAD request to a selected public address. It sends no cookies
                or authorization and follows no redirects.
              </p>
              <div className="nexus-actions">
                <button
                  disabled={busy || !enabled}
                  onClick={() => void checkHttps()}
                >
                  Check target HTTPS headers
                </button>
              </div>
            </>
          )}
          {https && (
            <section aria-label="REA target HTTPS observation">
              <h4>
                {https.state === "headers-observed"
                  ? "HTTPS response headers observed"
                  : https.state === "redirect-refused"
                    ? "HTTPS redirect refused"
                    : https.state === "blocked"
                      ? "HTTPS target blocked"
                      : "HTTPS observation unavailable"}
              </h4>
              <p>
                Status: {https.status ?? "Unknown"} · Checked {https.checkedAt}
              </p>
              {https.contentType && (
                <p style={{ overflowWrap: "anywhere" }}>
                  Reported content type: {https.contentType}
                </p>
              )}
              {https.contentLength !== null && (
                <p>Declared response length: {https.contentLength} bytes</p>
              )}
              <p>{https.notice}</p>
            </section>
          )}
        </section>
      )}
    </details>
  );
}
