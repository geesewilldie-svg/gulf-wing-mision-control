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
    runId: page.runId,
    sourceSha256: page.sourceSha256,
    receiptState: page.receiptState,
    mediaType: page.mediaType,
    bytes: page.bytes,
    source: page.text,
    ...(page.report
      ? {
          report: {
            kind: page.report.kind,
            title: page.report.title,
            description: page.report.description,
            headings: page.report.headings.map(({ level, text }) => ({
              level,
              text,
            })),
            linkTargets: page.report.linkTargets?.map(
              ({ url, label, relation }) => ({ url, label, relation }),
            ),
            links: page.report.links,
            scripts: page.report.scripts,
            images: page.report.images,
            forms: page.report.forms,
            scannedNodes: page.report.scannedNodes,
            truncated: page.report.truncated,
          },
        }
      : {}),
    executionReady: false,
    limitations:
      "Untrusted source from one bounded anonymous HTTPS GET. No scripts, subresources, browser, REA or model execution. This file is an editable observation export, not a signed receipt or ownership/health proof. Saving this file persists its source on your device; review before sharing.",
  };
}
