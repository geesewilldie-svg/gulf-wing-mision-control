import { dnsFailureDescription } from "../rea-target-dns";
import { retainOfflineInspection } from "./rea-offline-receipt";
import { createHash } from "node:crypto";
import { reviewReaTarget } from "../rea-target-review";
import type { ReaOfflineResult } from "../rea-offline-inspection";
import { observeReaTargetPage } from "./rea-target-page";
import { inspectReaProtocol } from "./rea-protocol";
import {
  OwnedBrowserCleanupError,
  withOwnedReaBrowser,
} from "./owned-rea-browser";
import { SyncError } from "./sync-store";
const operations = {
  preflight: (signal: AbortSignal) => inspectReaProtocol(signal),
  page: observeReaTargetPage,
  browser: withOwnedReaBrowser,
  inspect: inspectReaProtocol,
};
let active = false;
export async function inspectReaOfflineSource(
  value: unknown,
  signal: AbortSignal,
  run = operations,
  retain = retainOfflineInspection,
): Promise<ReaOfflineResult> {
  let target;
  try {
    target = reviewReaTarget(value);
  } catch (error) {
    throw new SyncError(400, (error as Error).message);
  }
  signal.throwIfAborted();
  if (active)
    throw new SyncError(429, "An offline source inspection is already active.");
  active = true;
  let hold = false;
  const bounded = AbortSignal.any([signal, AbortSignal.timeout(60000)]);
  try {
    await run.preflight(bounded);
    bounded.throwIfAborted();
    const page = await run.page(target.url, bounded);
    bounded.throwIfAborted();
    if (
      page.state !== "page-observed" ||
      page.text === null ||
      page.url !== target.url ||
      page.origin !== target.origin ||
      page.hostname !== target.hostname ||
      !["text/html", "text/plain"].includes(page.mediaType || "")
    )
      throw new SyncError(
        503,
        page.failureStage === "dns"
          ? dnsFailureDescription(page.dnsFailureReason) +
            " No HTTPS request or offline browser inspection was started. No retry was attempted."
          : "A complete fresh bounded source was not available. The site may have received one GET. No offline browser inspection was started or retried.",
      );
    const sourceSha256 = createHash("sha256")
      .update(page.text, "utf8")
      .digest("hex");
    const snapshot = await run.browser(
      bounded,
      async (fixture, activeSignal) => {
        if (!fixture.snapshot || fixture.snapshot.sourceSha256 !== sourceSha256)
          throw new SyncError(503, "Offline snapshot source binding failed.");
        const observed = await run.inspect(activeSignal, fixture);
        if (!observed.inspection)
          throw new SyncError(
            503,
            "Offline snapshot evidence was not accepted.",
          );
        return {
          version: 1 as const,
          url: target.url,
          completedAt: new Date().toISOString(),
          sourceCheckedAt: page.checkedAt,
          sourceSha256: fixture.snapshot.sourceSha256,
          fragmentSha256: fixture.snapshot.fragmentSha256,
          truncated: fixture.snapshot.truncated,
          fragmentBytes: fixture.snapshot.bytes,
          evidenceId: observed.inspection.evidenceId,
          evidenceSha256: observed.inspection.evidenceSha256,
          completeness: observed.inspection.completeness,
          executionReady: false as const,
          notice:
            "REA inspected a sanitized offline source snapshot on an owned loopback target. Page scripts/resources/forms/styles were omitted. REA/browser cleanup was accepted. This is not a live rendered-site inspection, security audit or general browser grant. Raw REA artifacts were not retained by Nexus; temporary process/browser directories were cleaned.",
        };
      },
      {
        sourceSnapshot: {
          source: page.text,
          mediaType: page.mediaType as "text/html" | "text/plain",
        },
      },
    );
    bounded.throwIfAborted();
    const receipt = await retain(snapshot);
    return { page, snapshot: { ...snapshot, ...receipt } };
  } catch (error) {
    if (
      error instanceof OwnedBrowserCleanupError &&
      error.ownedProcess &&
      error.ownedProcess.exitCode === null &&
      error.ownedProcess.signalCode === null
    ) {
      hold = true;
      error.ownedProcess.once("close", () => {
        active = false;
      });
    }
    throw error;
  } finally {
    if (!hold) active = false;
  }
}
