import { pageSourceReport } from "../lib/server/page-source-report";
import { test, expect } from "@playwright/test";
import { observeReaTargetPage as actualObserve } from "../lib/server/rea-target-page";
import { reviewReaTarget } from "../lib/rea-target-review";
import { fixtureRole, fixtureCookieHeader } from "./helpers/access";
import fs from "node:fs/promises";
const observeReaTargetPage = (...args: Parameters<typeof actualObserve>) =>
  actualObserve(args[0], args[1], args[2], async () => ({
    runId: "11111111-1111-4111-8111-111111111111" as const,
    sourceSha256: "a".repeat(64),
    receiptState: "pending" as const,
  }));
const target = reviewReaTarget("https://example.com/path");
const dns = () => ({
  ...target,
  checkedAt: new Date().toISOString(),
  state: "public-only" as const,
  addresses: [{ address: "8.8.8.8", family: 4 as const, ttl: 30 }],
  answerCount: 1,
  blockedAnswers: 0,
});
const signal = () => new AbortController().signal;
test("fresh DNS gates exactly one GET, sanitized failures withhold partial source", async () => {
  let resolves = 0,
    gets = 0;
  const read = {
    dns: async () => {
      resolves++;
      return dns();
    },
    get: async () => {
      gets++;
      return {
        text: "<script>untrusted</script>",
        bytes: 26,
        mediaType: "text/html",
      };
    },
  };
  expect((await observeReaTargetPage(target.url, signal(), read)).state).toBe(
    "page-observed",
  );
  expect((await observeReaTargetPage(target.url, signal(), read)).state).toBe(
    "page-observed",
  );
  expect([resolves, gets]).toEqual([2, 2]);
  const refused = await observeReaTargetPage(target.url, signal(), {
    ...read,
    dns: async () => ({
      ...dns(),
      addresses: [{ address: "127.0.0.1", family: 4, ttl: 0 }],
    }),
  });
  expect(refused.text).toBeNull();
  expect(refused.failureStage).toBe("dns");
  expect(refused.notice).toContain("No HTTPS request");
  expect(gets).toBe(2);
  const failed = await observeReaTargetPage(target.url, signal(), {
    ...read,
    get: async () => {
      throw Error("private transport details");
    },
  });
  expect(failed.state).toBe("unavailable");
  expect(failed.failureStage).toBe("https-or-source");
  expect(failed.notice).toContain("may have received");
  expect(JSON.stringify(failed)).not.toContain("private transport details");
  await expect(
    observeReaTargetPage("https://localhost/", signal(), read),
  ).rejects.toThrow();
});
test("compiled page endpoint rejects unsafe targets and caller transport overrides", async ({
  request,
  context,
}) => {
  await fixtureRole(context);
  const headers = {
    origin: "http://127.0.0.1:3000",
    cookie: fixtureCookieHeader("controller"),
  };
  const bad = await request.post("/api/sync/rea/target", {
    headers,
    data: { action: "inspect-rea-target-page", url: "https://localhost/" },
  });
  expect(bad.status()).toBe(400);
  const extra = await request.post("/api/sync/rea/target", {
    headers,
    data: {
      action: "inspect-rea-target-page",
      url: target.url,
      rejectUnauthorized: false,
    },
  });
  expect(extra.status()).toBe(400);
});
test("explicit source remains inert, fits desktop/phone and clears on edits", async ({
  page,
  context,
}, info) => {
  await fixtureRole(context);
  let gets = 0;
  await page.route("**/api/sync/rea/target/history", (route) =>
    route.fulfill({
      json: {
        state: "available",
        readAt: new Date().toISOString(),
        records: [
          {
            runId: "earlier",
            url: target.url,
            finishedAt: "2026-01-01T00:00:00.000Z",
            bytes: 84,
            mediaType: "text/html",
            sourceSha256: "a".repeat(64),
          },
        ],
        validRecords: 1,
        withheldRecords: 0,
        occupiedSlots: 1,
        capacity: 100,
        pageLimit: 20,
        generalSiteInspectionReady: false,
        notice: "Metadata snapshot",
      },
    }),
  );
  const source =
    '<script>window.__reaExecuted=true</script><img src="https://elsewhere.invalid/leak">';
  await page.route("**/api/sync/rea/target", (route) => {
    const body = route.request().postDataJSON();
    if (body.action === "review-rea-target")
      return route.fulfill({ json: target });
    if (body.action === "check-rea-target-dns")
      return route.fulfill({ json: dns() });
    if (body.action === "check-rea-target-https")
      return route.fulfill({
        json: {
          ...target,
          checkedAt: new Date().toISOString(),
          state: "headers-observed",
          status: 200,
          contentType: "text/html",
          contentLength: 1,
          pinnedAddress: "8.8.8.8",
          notice: "Headers only",
        },
      });
    gets++;
    expect(body).toEqual({
      action: "inspect-rea-target-page",
      url: target.url,
    });
    return route.fulfill({
      json: {
        ...target,
        checkedAt: new Date().toISOString(),
        state: "page-observed",
        runId: "current",
        sourceSha256: "a".repeat(64),
        receiptState: "saved",
        text: source,
        report: pageSourceReport(
          '<title>Example title</title><h1>Example heading</h1><a href="/next">next</a>',
          "text/html",
          target.url,
        ),
        bytes: source.length,
        mediaType: "text/html",
        notice: "Untrusted source only",
      },
    });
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
  await input.fill(target.url);
  await page
    .getByRole("button", { name: "Review website target", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Check target DNS", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Check target HTTPS headers", exact: true })
    .click();
  const button = page.getByRole("button", {
    name: "Inspect bounded page source",
    exact: true,
  });
  await expect(button).toBeVisible();
  expect(gets).toBe(0);
  await button.click();
  const region = page.getByRole("region", {
    name: "REA bounded page observation",
  });
  await expect(region.getByRole("textbox")).toHaveValue(source);
  await page
    .getByRole("button", { name: "Show saved page observations", exact: true })
    .click();
  const comparison = page.getByRole("region", {
    name: "Current source comparison",
  });
  await expect(comparison).toContainText("Same accepted source fingerprint");
  expect(gets).toBe(1);
  await fs.mkdir("artifacts/page-comparison", { recursive: true });
  await comparison.screenshot({
    path: `artifacts/page-comparison/${info.project.name}.png`,
  });
  await expect(
    region.getByRole("region", { name: "Page source report" }),
  ).toContainText("Example title");
  await expect(region).toContainText("Example heading");
  expect(
    await page.evaluate(() => Reflect.get(window, "__reaExecuted")),
  ).toBeUndefined();
  expect(await region.locator("script,img,iframe").count()).toBe(0);
  expect(
    await region.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);
  const downloadButton = page.getByRole("button", {
    name: "Download page observation",
    exact: true,
  });
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    downloadButton.click(),
  ]);
  expect(download.suggestedFilename()).toBe(
    "nexus-page-source-observation.json",
  );
  const saved = JSON.parse(await fs.readFile((await download.path())!, "utf8"));
  expect(saved.source).toBe(source);
  expect(saved.report.title).toBe("Example title");
  expect(saved.target.url).toBe(target.url);
  expect(saved.executionReady).toBe(false);
  expect(saved.limitations).toContain("not a signed receipt");
  expect(gets).toBe(1);
  expect((await downloadButton.boundingBox())!.height).toBeGreaterThanOrEqual(
    44,
  );
  await fs.mkdir("artifacts/rea-target-page", { recursive: true });
  await downloadButton.locator("..").screenshot({
    path: `artifacts/rea-target-page/${info.project.name}-export.png`,
  });
  await region.screenshot({
    path: `artifacts/rea-target-page/${info.project.name}.png`,
  });
  const selectLink = region.getByRole("button", {
    name: "Select linked target",
    exact: true,
  });
  await expect(selectLink).toBeVisible();
  await selectLink.click();
  await expect(input).toHaveValue("https://example.com/next");
  expect(gets).toBe(1);
  await expect(
    page.getByRole("region", { name: "Reviewed REA website target" }),
  ).toHaveCount(0);
  await expect(region).toHaveCount(0);
  await expect(comparison).toHaveCount(0);
  await expect(downloadButton).toHaveCount(0);
});

test("cancellation after attempted GET returns no partial result or retry", async () => {
  let gets = 0;
  const controller = new AbortController();
  await expect(
    observeReaTargetPage(target.url, controller.signal, {
      dns: async () => dns(),
      get: async () => {
        gets++;
        controller.abort();
        return { text: "partial", bytes: 7, mediaType: "text/plain" };
      },
    }),
  ).rejects.toThrow("cancelled");
  expect(gets).toBe(1);
});
