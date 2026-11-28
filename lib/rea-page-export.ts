import type { ReaTargetPage } from "./rea-target-page";

/** Explicit projection: never spread transport/client objects into evidence. */
export function reaPageExport(page: ReaTargetPage) {
  if (page.state !== "page-observed" || page.text === null)
    throw Error("A complete page observation is required.");
  return {
    format: "nexus-page-source-observation",
    version: 1,
    exportedAt: new Date().toISOString(),
    target: { url: page.url, origin: page.origin, hostname: page.hostname },
    observedAt: page.checkedAt,
    mediaType: page.mediaType,
    bytes: page.bytes,
    source: page.text,
    executionReady: false,
    limitations:
      "Untrusted source from one bounded anonymous HTTPS GET. No scripts, subresources, browser, REA or model execution. This file is an editable observation export, not a signed receipt or ownership/health proof. Saving this file persists its source on your device; review before sharing.",
  };
}
