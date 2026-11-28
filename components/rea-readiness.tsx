"use client";
import { reaSessionExport } from "@/lib/rea-session-export";
import { useEffect, useRef, useState } from "react";
import ReaSelfTestHistory from "./rea-self-test-history";
import type {
  ReaReadiness as Status,
  ReaProtocolObservation,
  ReaBrowserObservation,
} from "@/lib/rea-readiness";
export default function ReaReadiness({
  initialResult,
  initialProtocol,
  initialBrowserTest,
}: {
  initialResult?: Status;
  initialProtocol?: ReaProtocolObservation;
  initialBrowserTest?: ReaBrowserObservation;
} = {}) {
  const [data, setData] = useState<Status | null>(initialResult || null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [protocol, setProtocol] = useState<ReaProtocolObservation | null>(
    initialProtocol || null,
  );
  const [browserTest, setBrowserTest] = useState<ReaBrowserObservation | null>(
    initialBrowserTest || null,
  );
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  function downloadSession() {
    if (!browserTest || busy) return;
    let url: string | undefined;
    try {
      url = URL.createObjectURL(
        new Blob([JSON.stringify(reaSessionExport(browserTest), null, 2)], {
          type: "application/json",
        }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = "nexus-rea-session-result.json";
      link.click();
    } catch {
      setError(
        "The browser could not prepare the session result download. The displayed result remains available.",
      );
    } finally {
      if (url) {
        const created = url;
        setTimeout(() => URL.revokeObjectURL(created), 1000);
      }
    }
  }
  async function inspect(testProtocol = false, testBrowser = false) {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setData(null);
    setProtocol(null);
    setBrowserTest(null);
    setError("");
    setBusy(true);
    try {
      const response = await fetch("/api/sync/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: testBrowser
            ? "rea-browser-self-test"
            : testProtocol
              ? "rea-protocol-check"
              : "rea-preflight",
        }),
        signal: controller.signal,
      });
      const result = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok)
        throw Error(result.error || "REA prerequisite check unavailable.");
      if (testBrowser) setBrowserTest(result);
      else if (testProtocol) setProtocol(result);
      else setData(result);
    } catch (failure) {
      if (!controller.signal.aborted) setError((failure as Error).message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <details
      open={
        initialResult || initialProtocol || initialBrowserTest
          ? true
          : undefined
      }
    >
      <summary>REA inspection prerequisites</summary>
      <p>
        Inspect Nexus's Node runtime and the fixed isolated tool metadata. This
        does not install or run REA.
      </p>
      <button disabled={busy} onClick={() => void inspect()}>
        Check REA prerequisites
      </button>
      <p>
        The protocol test starts a short-lived local REA process and reads its
        catalog. No browser is attached and no inspection tool is called.
      </p>
      <button disabled={busy} onClick={() => void inspect(true)}>
        Test REA protocol without browser
      </button>
      <p>
        The browser self-test opens a fresh temporary headless browser on a
        fixed local test page, inspects it once and closes it. It stores a small
        local diagnostic receipt; it does not use personal tabs or accounts.
      </p>
      <button disabled={busy} onClick={() => void inspect(false, true)}>
        Test REA owned browser inspection
      </button>
      {browserTest && (
        <section aria-label="REA owned browser self-test results">
          <p>{browserTest.notice}</p>
          <p>
            Run {browserTest.runId} · Receipt: {browserTest.receiptState} ·
            Evidence: {browserTest.evidenceId} · Capture status:{" "}
            {browserTest.completeness}
          </p>
          <p>
            Download this session's metadata even if its history receipt is
            pending. This keeps a browser-managed copy; it does not repair the
            receipt or rerun the test. No page capture or target endpoint is
            included.
          </p>
          <div className="nexus-actions">
            <button disabled={busy} onClick={downloadSession}>
              Download this REA diagnostic
            </button>
          </div>
        </section>
      )}
      {busy && (
        <button
          onClick={() => {
            pending.current?.abort();
            setBusy(false);
            setError(
              "REA check cancelled; process cleanup may still be finishing.",
            );
          }}
        >
          Cancel REA check
        </button>
      )}
      {busy && <p role="status">Checking REA…</p>}
      {protocol && (
        <section aria-label="REA protocol results">
          <p>{protocol.notice}</p>
          <p>
            Protocol server version: {protocol.serverVersion}. Checked{" "}
            {protocol.checkedAt}.
          </p>
          <ul>
            {protocol.tools.map((tool) => (
              <li key={tool.name} style={{ overflowWrap: "anywhere" }}>
                {tool.name} · Schema SHA-256: {tool.schemaSha256}
              </li>
            ))}
          </ul>
        </section>
      )}
      {error && <p role="status">{error}</p>}
      <ReaSelfTestHistory />
      {data && (
        <section aria-label="REA prerequisite results">
          <p>
            Node {data.nodeVersion} ·{" "}
            {data.runtimeCompatible
              ? "Meets pinned runtime range"
              : "Does not meet pinned runtime range"}
          </p>
          <p>
            Expected {data.expected.package}@{data.expected.version} · Node
            range: {data.expected.engines}
          </p>
          <p>
            Isolated package:{" "}
            {data.packageState === "missing"
              ? "Not installed at the managed location"
              : data.packageState === "pinned-metadata"
                ? "Pinned metadata found; integrity/execution unverified"
                : data.packageState === "different-metadata"
                  ? "Different package metadata; not accepted"
                  : "Unavailable or unsafe metadata; not accepted"}
          </p>
          <p>{data.notice}</p>
          <p>Checked {data.checkedAt}. Adapter ready: no.</p>
        </section>
      )}
    </details>
  );
}
