import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { handleReaReconstruction } from "../app/api/sync/nexus/rea/reconstruct/handler";
import { reviewReaTarget } from "../lib/rea-target-review";
import { inspectReaOfflineSource } from "../lib/server/rea-offline-inspection";
import { reaSourceSnapshot } from "../lib/server/rea-source-snapshot";
import { fixtureCookieHeader } from "./helpers/access";
import { ownedBrowserFixtureOptions } from "./helpers/owned-browser-fixture";
import { withOwnedReaBrowser } from "../lib/server/owned-rea-browser";
import { withReaRunWorkspace } from "../lib/server/rea-run-workspace";
import { reaCatalogExchange, type OwnedReaInspection } from "../lib/server/rea-protocol";
import { readReaOfflineHistory } from "../lib/server/rea-offline-history";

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

  test("real pinned REA returns a saved controller receipt from a sanitized fixture", async () => {
    const node = process.env.NEXUS_REA_TEST_NODE;
    const pkg = process.env.NEXUS_REA_TEST_PACKAGE;
    test.skip(!node || !pkg, "Explicit isolated compatible REA fixtures required.");
    const source = "<h2>Owned cleaning sample</h2><script>fixtureOnly()</script>";
    let ownedOrigin = "";
    const runRea = (signal: AbortSignal, fixture?: OwnedReaInspection) =>
      withReaRunWorkspace(async (workspace, track) => {
        const child = spawn(node!, [path.join(pkg!, "scripts", "rea.mjs"), "mcp"], {
          cwd: workspace.cwd, env: workspace.env, stdio: "pipe",
        });
        track(child);
        const result = await reaCatalogExchange(child, signal, fixture);
        expect(child.exitCode).toBe(0);
        return {
          ...result, checkedAt: new Date().toISOString(),
          protocolVerified: true, browserReady: Boolean(fixture && result.inspection),
          toolsCalled: fixture ? 1 : 0, notice: "Pinned REA test fixture",
        };
      });

    const response = await handleReaReconstruction(request(), (target, signal) =>
      inspectReaOfflineSource(target, signal, {
        preflight: runRea,
        page: async (targetUrl) => {
          expect(targetUrl).toBe(url);
          return {
            ...reviewReaTarget(targetUrl), state: "page-observed",
            checkedAt: new Date().toISOString(), bytes: Buffer.byteLength(source),
            text: source, mediaType: "text/html",
          };
        },
        browser: (active, observe, options) =>
          withOwnedReaBrowser(active, async (fixture, browserSignal) => {
            ownedOrigin = fixture.origin;
            expect(ownedOrigin).toMatch(/^http:\/\/127\.0\.0\.1:/);
            expect(fixture.snapshot?.fragmentSha256).toBe(sha256("<h2>Owned cleaning sample</h2>"));
            return observe(fixture, browserSignal);
          }, { ...options, ...ownedBrowserFixtureOptions() }),
        inspect: runRea,
      }),
    );
    expect(response.status, await response.clone().text()).toBe(200);
    const payload = await response.json();
    const snapshot = payload.inspection.snapshot;
    expect(snapshot.receiptState).toBe("saved");
    expect(snapshot.executionReady).toBe(false);
    expect(payload.job).toMatchObject({
      stage: "specifying", generatedArtifactIds: [],
      evidence: [{
        sourceUrl: url, artifactId: snapshot.evidenceId, sha256: snapshot.evidenceSha256,
      }],
    });
    expect(snapshot.evidenceSha256).toMatch(/^[a-f0-9]{64}$/);
    const history = await readReaOfflineHistory(new AbortController().signal);
    expect(history.records).toEqual(expect.arrayContaining([
      expect.objectContaining({ runId: snapshot.runId, evidenceSha256: snapshot.evidenceSha256 }),
    ]));
    await expect(fetch(ownedOrigin)).rejects.toThrow();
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
