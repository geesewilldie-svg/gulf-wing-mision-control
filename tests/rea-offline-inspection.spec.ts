import { EventEmitter } from "node:events";
import { OwnedBrowserCleanupError } from "../lib/server/owned-rea-browser";
import { test, expect } from "@playwright/test";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { inspectReaOfflineSource as actualInspect } from "../lib/server/rea-offline-inspection";
import { fixtureRole, fixtureCookieHeader } from "./helpers/access";
import { reviewReaTarget } from "../lib/rea-target-review";
const inspectReaOfflineSource = (...args: Parameters<typeof actualInspect>) =>
  actualInspect(args[0], args[1], args[2], async () => ({
    runId: "11111111-1111-4111-8111-111111111111" as const,
    receiptState: "pending" as const,
  }));
const url = "https://example.com/path",
  source = "<h2>Captured source</h2>",
  hash = createHash("sha256").update(source).digest("hex");
const pageData = {
  ...reviewReaTarget(url),
  checkedAt: new Date().toISOString(),
  state: "page-observed",
  text: source,
  bytes: source.length,
  mediaType: "text/html",
};
function operations() {
  const calls: string[] = [];
  const run = {
    preflight: async () => {
      calls.push("preflight");
    },
    page: async () => {
      calls.push("page");
      return pageData;
    },
    browser: async (_signal: any, callback: any, options: any) => {
      calls.push("browser");
      expect(options).toEqual({
        sourceSnapshot: { source, mediaType: "text/html" },
      });
      return callback(
        {
          snapshot: {
            sourceSha256: hash,
            fragmentSha256: "a".repeat(64),
            bytes: 100,
            truncated: false,
          },
        },
        new AbortController().signal,
      );
    },
    inspect: async () => {
      calls.push("inspect");
      return {
        inspection: {
          evidenceId: "ev_" + "b".repeat(64),
          evidenceSha256: "c".repeat(64),
          completeness: "policy_filtered",
        },
      };
    },
  };
  return { calls, run };
}
test("pipeline verifies before fresh GET, binds source to owned snapshot and invokes one inspection", async () => {
  const { calls, run } = operations();
  const result = await inspectReaOfflineSource(
    url,
    new AbortController().signal,
    run as any,
  );
  expect(calls).toEqual(["preflight", "page", "browser", "inspect"]);
  expect(result.snapshot.sourceSha256).toBe(hash);
  expect(result.snapshot.executionReady).toBe(false);
  expect(result.page.text).toBe(source);
  const failed = operations();
  failed.run.preflight = async () => {
    throw Error("fixture preflight refusal");
  };
  await expect(
    inspectReaOfflineSource(
      url,
      new AbortController().signal,
      failed.run as any,
    ),
  ).rejects.toThrow();
  expect(failed.calls).toEqual([]);
  const unavailable = operations();
  unavailable.run.page = async () =>
    ({ ...pageData, state: "unavailable", text: null }) as any;
  await expect(
    inspectReaOfflineSource(
      url,
      new AbortController().signal,
      unavailable.run as any,
    ),
  ).rejects.toThrow("No offline browser");
  expect(unavailable.calls).toEqual(["preflight"]);
  const dnsFailure = operations();
  dnsFailure.run.page = async () =>
    ({
      ...pageData,
      state: "unavailable",
      text: null,
      failureStage: "dns",
      dnsFailureReason: "resolver-refused",
    }) as any;
  await expect(
    inspectReaOfflineSource(
      url,
      new AbortController().signal,
      dnsFailure.run as any,
    ),
  ).rejects.toThrow("No HTTPS request");
  expect(dnsFailure.calls).not.toContain("browser");
  await expect(
    inspectReaOfflineSource(
      url,
      new AbortController().signal,
      dnsFailure.run as any,
    ),
  ).rejects.toThrow("configured resolver refused");
  const wrong = operations();
  wrong.run.browser = async (_signal, callback) =>
    callback(
      { snapshot: { sourceSha256: "d".repeat(64) } },
      new AbortController().signal,
    );
  await expect(
    inspectReaOfflineSource(
      url,
      new AbortController().signal,
      wrong.run as any,
    ),
  ).rejects.toThrow("binding failed");
  expect(wrong.calls).not.toContain("inspect");
});
test("cancellation stops before browser and unclosed-browser cleanup holds admission", async () => {
  const cancelled = operations(),
    controller = new AbortController();
  cancelled.run.page = async () => {
    controller.abort();
    return pageData;
  };
  await expect(
    inspectReaOfflineSource(url, controller.signal, cancelled.run as any),
  ).rejects.toThrow();
  expect(cancelled.calls).not.toContain("browser");
  const uncertain = operations();
  const child = Object.assign(new EventEmitter(), {
    exitCode: null,
    signalCode: null,
  });
  uncertain.run.browser = async () => {
    throw new OwnedBrowserCleanupError(child as any);
  };
  await expect(
    inspectReaOfflineSource(
      url,
      new AbortController().signal,
      uncertain.run as any,
    ),
  ).rejects.toThrow("cleanup");
  const next = operations();
  await expect(
    inspectReaOfflineSource(url, new AbortController().signal, next.run as any),
  ).rejects.toMatchObject({ status: 429 });
  expect(next.calls).toEqual([]);
  child.emit("close");
  await expect(
    inspectReaOfflineSource(url, new AbortController().signal, next.run as any),
  ).resolves.toHaveProperty("snapshot");
});
test("compiled offline action rejects unsafe targets and overrides under controller/origin gates", async ({
  request,
}) => {
  const headers = {
    origin: "http://127.0.0.1:3000",
    cookie: fixtureCookieHeader("controller"),
  };
  expect(
    (
      await request.post("/api/sync/rea/target", {
        headers,
        data: {
          action: "inspect-rea-offline-source",
          url: "https://localhost/",
        },
      })
    ).status(),
  ).toBe(400);
  expect(
    (
      await request.post("/api/sync/rea/target", {
        headers,
        data: {
          action: "inspect-rea-offline-source",
          url,
          source: "caller HTML",
        },
      })
    ).status(),
  ).toBe(400);
  expect(
    (
      await request.post("/api/sync/rea/target", {
        headers: { ...headers, cookie: fixtureCookieHeader("display") },
        data: { action: "inspect-rea-offline-source", url },
      })
    ).status(),
  ).toBe(403);
});
test("desktop/phone snapshot invocation stays explicit and clears after target edits", async ({
  page,
  context,
}, info) => {
  await fixtureRole(context);
  let offline = 0,
    refuseOffline = false;
  const snapshot = {
    version: 1,
    url,
    completedAt: new Date().toISOString(),
    sourceCheckedAt: pageData.checkedAt,
    sourceSha256: hash,
    fragmentSha256: "a".repeat(64),
    fragmentBytes: 100,
    truncated: false,
    evidenceId: "ev_" + "b".repeat(64),
    evidenceSha256: "c".repeat(64),
    completeness: "policy_filtered",
    executionReady: false,
    notice: "Sanitized offline source inspected; no live browser navigation.",
  };
  await page.route("**/api/sync/rea/target", (route) => {
    const body = route.request().postDataJSON();
    const base = reviewReaTarget(body.url);
    if (body.action === "review-rea-target")
      return route.fulfill({ json: base });
    if (body.action === "check-rea-target-dns")
      return route.fulfill({
        json: {
          ...base,
          state: "public-only",
          checkedAt: new Date().toISOString(),
          addresses: [],
          answerCount: 1,
          blockedAnswers: 0,
        },
      });
    if (body.action === "check-rea-target-https")
      return route.fulfill({
        json: {
          ...base,
          state: "headers-observed",
          checkedAt: new Date().toISOString(),
          notice: "headers",
          status: 200,
          contentType: "text/html",
          contentLength: 1,
          pinnedAddress: "8.8.8.8",
        },
      });
    if (body.action === "inspect-rea-target-page")
      return route.fulfill({ json: pageData });
    offline++;
    if (refuseOffline)
      return route.fulfill({
        status: 503,
        json: {
          error:
            "The configured resolver refused at least one DNS query. No HTTPS request or offline browser inspection was started. No retry was attempted.",
        },
      });
    expect(body).toEqual({ action: "inspect-rea-offline-source", url });
    return route.fulfill({ json: { page: pageData, snapshot } });
  });
  await page.goto("/nexus");
  await page.getByRole("button", { name: "Connections", exact: true }).click();
  await page
    .getByRole("button", { name: "Models and tools", exact: true })
    .click();
  await page
    .getByText("Website inspection target review", { exact: true })
    .click();
  const input = page.getByRole("textbox", {
    name: "REA website target",
    exact: true,
  });
  await input.fill(url);
  await page
    .getByRole("button", { name: "Review website target", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Check target DNS", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Check target HTTPS headers", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Inspect bounded page source", exact: true })
    .click();
  expect(offline).toBe(0);
  await page
    .getByRole("button", {
      name: "Inspect offline snapshot with REA",
      exact: true,
    })
    .click();
  const region = page.getByRole("region", {
    name: "REA offline snapshot result",
  });
  await expect(region).toContainText("Offline source snapshot inspected");
  expect(offline).toBe(1);
  expect(
    await region.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);
  await fs.mkdir("artifacts/rea-offline-inspection", { recursive: true });
  await region.screenshot({
    path: `artifacts/rea-offline-inspection/${info.project.name}.png`,
  });
  refuseOffline = true;
  await page
    .getByRole("button", {
      name: "Inspect offline snapshot with REA",
      exact: true,
    })
    .click();
  const failure = page
    .getByRole("status")
    .filter({ hasText: "No HTTPS request" });
  await expect(failure).toBeVisible();
  await expect(region).toHaveCount(0);
  expect(offline).toBe(2);
  await failure.screenshot({
    path: `artifacts/rea-offline-inspection/${info.project.name}-dns-refusal.png`,
  });
  await input.fill("https://example.com/other");
  await expect(region).toHaveCount(0);
});
