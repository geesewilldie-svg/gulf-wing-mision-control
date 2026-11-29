import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { retainPageObservation } from "../lib/server/page-observation-receipt";
import { readPageObservationHistory } from "../lib/server/page-observation-history";
import { fixtureRole, fixtureCookieHeader } from "./helpers/access";
test("completed metadata is create-only and excludes source bodies; malformed/symlink records are withheld", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "page-history-")),
    prior = process.env.GW_SYNC_DATA_DIR;
  process.env.GW_SYNC_DATA_DIR = dir;
  try {
    const source = "PRIVATE_SOURCE_BODY";
    const result = await retainPageObservation(
      "https://example.com/path",
      new Date().toISOString(),
      source.length,
      "text/plain",
      source,
    );
    expect(result.receiptState).toBe("saved");
    const file = path.join(dir, "page-observation-receipts", "0.json"),
      original = await fs.readFile(file, "utf8");
    expect(original).not.toContain(source);
    const read = await readPageObservationHistory(new AbortController().signal);
    expect(read.records).toHaveLength(1);
    expect(read.records[0].sourceSha256).toBe(result.sourceSha256);
    await fs.writeFile(
      path.join(dir, "page-observation-receipts", "1.json"),
      "{}",
    );
    await fs.symlink(
      file,
      path.join(dir, "page-observation-receipts", "2.json"),
    );
    expect(
      (await readPageObservationHistory(new AbortController().signal))
        .withheldRecords,
    ).toBe(2);
    for (let i = 3; i < 100; i++)
      await fs.writeFile(
        path.join(dir, "page-observation-receipts", i + ".json"),
        "occupied",
      );
    expect(
      (
        await retainPageObservation(
          "https://example.com/path",
          new Date().toISOString(),
          1,
          "text/plain",
          "x",
        )
      ).receiptState,
    ).toBe("pending");
    expect(await fs.readFile(file, "utf8")).toBe(original);
  } finally {
    if (prior === undefined) delete process.env.GW_SYNC_DATA_DIR;
    else process.env.GW_SYNC_DATA_DIR = prior;
    await fs.rm(dir, { recursive: true, force: true });
  }
});
test("history endpoint requires controller and returns no source bodies", async ({
  request,
}) => {
  const display = await request.get("/api/sync/rea/target/history", {
    headers: { cookie: fixtureCookieHeader("display") },
  });
  expect(display.status()).toBe(403);
  const controller = await request.get("/api/sync/rea/target/history", {
    headers: { cookie: fixtureCookieHeader("controller") },
  });
  expect(controller.status()).toBe(200);
  expect((await controller.json()).records).toEqual([]);
});
test("saved metadata remains explicit, bounded and readable on desktop/phone", async ({
  page,
  context,
}, info) => {
  await fixtureRole(context);
  let reads = 0;
  await page.route("**/api/sync/rea/target/history", (route) => {
    reads++;
    return route.fulfill({
      json: {
        state: "available",
        readAt: new Date().toISOString(),
        records: [
          {
            runId: "local-run",
            url: "https://example.com/path",
            finishedAt: new Date().toISOString(),
            bytes: 100,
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
        notice: "Historical metadata only; no website request.",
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
    .getByRole("button", { name: "Show saved page observations", exact: true })
    .click();
  const region = page.getByRole("region", {
    name: "Saved page observation metadata",
  });
  await expect(region).toContainText("Source SHA-256");
  expect(reads).toBe(1);
  expect(
    await region.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);
  await fs.mkdir("artifacts/page-history", { recursive: true });
  await region.screenshot({
    path: `artifacts/page-history/${info.project.name}.png`,
  });
});
