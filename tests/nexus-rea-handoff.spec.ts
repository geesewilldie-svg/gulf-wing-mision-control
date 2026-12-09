import { createHash } from "node:crypto";
import { test, expect } from "@playwright/test";
import { handleReaReconstruction } from "../app/api/sync/nexus/rea/reconstruct/handler";
import { reviewReaTarget } from "../lib/rea-target-review";
import { inspectReaOfflineSource } from "../lib/server/rea-offline-inspection";
import { reaSourceSnapshot } from "../lib/server/rea-source-snapshot";
import { fixtureCookieHeader } from "./helpers/access";

const url = "https://example.com/owned-checklist";
const endpoint = "http://127.0.0.1:3000/api/sync/nexus/rea/reconstruct";
const body = {
  jobId: "fixture-job", targetUrl: url, workspaceId: "fixture",
  requestedBy: "fixture-controller", scope: "public", maxPages: 1, maxDurationMs: 60000,
};
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

function request(data = body) {
  return new Request(endpoint, {
    method: "POST",
    headers: {
      cookie: fixtureCookieHeader("controller"),
      "content-type": "application/json",
    },
    body: JSON.stringify(data),
  });
}

test.describe("REA controller handoff against an owned fixture", () => {
  let previous: string | undefined;
  test.beforeEach(() => {
    previous = process.env.GW_SYNC_DATA_DIR;
    process.env.GW_SYNC_DATA_DIR = process.env.GW_SYNC_TEST_ROOT!;
  });
  test.afterEach(() => {
    if (previous === undefined) delete process.env.GW_SYNC_DATA_DIR;
    else process.env.GW_SYNC_DATA_DIR = previous;
  });

  test("routes fixture source through the real sanitizer and stops at specification", async () => {
    const source = '<main><h2>Sample cleaning checklist</h2><script>fixtureOnly()</script></main>';
    const expectedFragment = "<main><h2>Sample cleaning checklist</h2></main>";
    const evidenceHash = "b".repeat(64);
    let receiptCount = 0;
    const response = await handleReaReconstruction(request(), (target, signal) =>
      inspectReaOfflineSource(target, signal, {
        preflight: async () => ({} as Awaited<ReturnType<NonNullable<Parameters<typeof inspectReaOfflineSource>[2]>["preflight"]>>),
        page: async (targetUrl) => {
          expect(targetUrl).toBe(url);
          return {
            ...reviewReaTarget(targetUrl), state: "page-observed",
            checkedAt: new Date().toISOString(), bytes: Buffer.byteLength(source),
            text: source, mediaType: "text/html",
          };
        },
        browser: async (active, observe, options) => {
          expect(options?.sourceSnapshot).toEqual({ source, mediaType: "text/html" });
          const fragment = reaSourceSnapshot(source, "text/html");
          expect(fragment.html).toBe(expectedFragment);
          return observe({ snapshot: {
            sourceSha256: sha256(source), fragmentSha256: sha256(fragment.html),
            bytes: fragment.bytes, truncated: fragment.truncated,
          } } as Parameters<typeof observe>[0], active);
        },
        inspect: async () => ({
          inspection: { evidenceId: "ev_" + evidenceHash, evidenceSha256: evidenceHash, completeness: "policy_filtered" },
        }) as Awaited<ReturnType<NonNullable<Parameters<typeof inspectReaOfflineSource>[2]>["inspect"]>>,
      }, async (snapshot) => {
        receiptCount++;
        expect(snapshot.executionReady).toBe(false);
        expect(snapshot.fragmentSha256).toBe(sha256(expectedFragment));
        return { runId: "11111111-1111-4111-8111-111111111111", receiptState: "saved" };
      }),
    );
    expect(response.status, await response.clone().text()).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const payload = await response.json();
    expect(payload.job).toMatchObject({
      stage: "specifying", request: body, generatedArtifactIds: [],
      evidence: [{ sourceUrl: url, kind: "dom", sha256: evidenceHash }],
    });
    expect(payload.inspection.snapshot).toMatchObject({
      receiptState: "saved", executionReady: false, sourceSha256: sha256(source),
    });
    expect(receiptCount).toBe(1);
  });

  test("honors a shorter deadline and discards any result after it", async () => {
    let cancelled = false;
    const response = await handleReaReconstruction(request({ ...body, maxDurationMs: 1000 }),
      async (_target, signal) => {
        const keepAlive = setTimeout(() => {}, 1800);
        try {
          await new Promise<void>((resolve) => signal.addEventListener("abort", () => {
            cancelled = true;
            resolve();
          }, { once: true }));
        } finally {
          clearTimeout(keepAlive);
        }
        return {} as Awaited<ReturnType<typeof inspectReaOfflineSource>>;
      },
    );
    expect(cancelled).toBe(true);
    expect(response.status).toBe(504);
    expect(await response.json()).toEqual({ error: "The inspection exceeded its time limit." });
  });
});
