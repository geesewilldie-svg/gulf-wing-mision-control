import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { retainOfflineInspection } from "../lib/server/rea-offline-receipt";
import { readReaOfflineHistory } from "../lib/server/rea-offline-history";
import { fixtureRole, fixtureCookieHeader } from "./helpers/access";
import type { ReaOfflineInspection } from "../lib/rea-offline-inspection";
const snapshot: ReaOfflineInspection = {
  version: 1,
  url: "https://example.com/path",
  completedAt: "2026-11-29T12:00:00.000Z",
  sourceCheckedAt: "2026-11-29T11:59:00.000Z",
  sourceSha256: "a".repeat(64),
  fragmentSha256: "b".repeat(64),
  fragmentBytes: 100,
  truncated: false,
  evidenceId: "ev_" + "c".repeat(64),
  evidenceSha256: "d".repeat(64),
  completeness: "policy_filtered",
  executionReady: false,
  notice: "PRIVATE_NOTICE",
};
test("offline metadata is create-only and excludes source/artifacts/notice; malformed records withhold", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "offline-history-")),
    prior = process.env.GW_SYNC_DATA_DIR;
  process.env.GW_SYNC_DATA_DIR = dir;
  try {
    const saved = await retainOfflineInspection({
      ...snapshot,
      source: "PRIVATE_SOURCE",
      rawArtifact: "PRIVATE_ARTIFACT",
    } as any);
    expect(saved.receiptState).toBe("saved");
    const file = path.join(dir, "rea-offline-receipts", "0.json"),
      original = await fs.readFile(file, "utf8");
    expect(original).not.toContain("PRIVATE_");
    const history = await readReaOfflineHistory(new AbortController().signal);
    expect(history.records).toHaveLength(1);
    expect(history.records[0].runId).toBe(saved.runId);
    expect(history.records[0].sourceSha256).toBe(snapshot.sourceSha256);
    await fs.writeFile(path.join(dir, "rea-offline-receipts", "1.json"), "{}");
    await fs.symlink(file, path.join(dir, "rea-offline-receipts", "2.json"));
    expect(
      (await readReaOfflineHistory(new AbortController().signal))
        .withheldRecords,
    ).toBe(2);
    for (let i = 3; i < 100; i++)
      await fs.writeFile(
        path.join(dir, "rea-offline-receipts", i + ".json"),
        "occupied",
      );
    expect((await retainOfflineInspection(snapshot)).receiptState).toBe(
      "pending",
    );
    expect(await fs.readFile(file, "utf8")).toBe(original);
  } finally {
    if (prior === undefined) delete process.env.GW_SYNC_DATA_DIR;
    else process.env.GW_SYNC_DATA_DIR = prior;
    await fs.rm(dir, { recursive: true, force: true });
  }
});
test("offline history endpoint requires controller", async ({ request }) => {
  expect(
    (
      await request.get("/api/sync/rea/target/offline-history", {
        headers: { cookie: fixtureCookieHeader("display") },
      })
    ).status(),
  ).toBe(403);
  const result = await request.get("/api/sync/rea/target/offline-history", {
    headers: { cookie: fixtureCookieHeader("controller") },
  });
  expect(result.status()).toBe(200);
  expect((await result.json()).records).toEqual([]);
});
test("history stays explicit and exports saved metadata without inspection", async ({
  page,
  context,
}, info) => {
  await fixtureRole(context);
  let reads = 0;
  const record = {
    ...snapshot,
    runId: "saved-record",
    finishedAt: snapshot.completedAt,
    receiptState: "saved",
    notice: "Historical offline metadata only.",
  };
  await page.route("**/api/sync/rea/target/offline-history", (route) => {
    reads++;
    return route.fulfill({
      json: {
        state: "available",
        readAt: new Date().toISOString(),
        records: [record],
        validRecords: 1,
        withheldRecords: 0,
        occupiedSlots: 1,
        capacity: 100,
        pageLimit: 20,
        generalSiteInspectionReady: false,
        notice: "Saved history; no tool action.",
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
  expect(reads).toBe(0);
  await page
    .getByRole("button", {
      name: "Show saved offline REA inspections",
      exact: true,
    })
    .click();
  const region = page.getByRole("region", {
    name: "Saved offline REA inspections",
    exact: true,
  });
  await expect(region).toContainText("Saved run: saved-record");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    region
      .getByRole("button", {
        name: "Download offline REA metadata",
        exact: true,
      })
      .click(),
  ]);
  const exported = JSON.parse(
    await fs.readFile((await download.path())!, "utf8"),
  );
  expect(exported.runId).toBe("saved-record");
  expect(exported.receiptState).toBe("saved");
  expect(reads).toBe(1);
  expect(
    await region.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);
  await fs.mkdir("artifacts/rea-offline-history", { recursive: true });
  await region.screenshot({
    path: `artifacts/rea-offline-history/${info.project.name}.png`,
  });
});
