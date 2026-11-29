import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import { offlineHistoryIntent } from "../lib/offline-history-intent";
import { conversationOfflineHistory } from "../lib/server/conversation-offline-history";
import { fixtureRole, fixtureCookieHeader } from "./helpers/access";
import { openAssistant } from "./helpers/assistant";
import type { ReaOfflineHistory } from "../lib/rea-offline-inspection";
const history: ReaOfflineHistory = {
  state: "available",
  readAt: "2026-11-29T12:00:00.000Z",
  records: [
    {
      version: 1,
      runId: "saved-record",
      receiptState: "saved",
      url: "https://example.com/path",
      completedAt: "2026-11-29T12:00:00.000Z",
      finishedAt: "2026-11-29T12:00:00.000Z",
      sourceCheckedAt: "2026-11-29T11:59:00.000Z",
      sourceSha256: "a".repeat(64),
      fragmentSha256: "b".repeat(64),
      fragmentBytes: 100,
      truncated: false,
      evidenceId: "ev_" + "c".repeat(64),
      evidenceSha256: "d".repeat(64),
      completeness: "policy_filtered",
      executionReady: false,
      notice: "Historical offline metadata only.",
    },
  ],
  validRecords: 1,
  withheldRecords: 0,
  occupiedSlots: 1,
  capacity: 100,
  pageLimit: 20,
  generalSiteInspectionReady: false,
  notice: "Saved metadata only; no site/tool action.",
};
test("exact history intent has no-effect help, one local read and cancellation", async () => {
  expect(
    offlineHistoryIntent("Nexus, please show saved offline REA inspections."),
  ).toBe("history");
  expect(
    offlineHistoryIntent("Show saved offline REA inspections and open them"),
  ).toBe("help");
  expect(offlineHistoryIntent("Tell me about offline REA")).toBeNull();
  let reads = 0;
  const read = async () => {
    reads++;
    return history;
  };
  await conversationOfflineHistory("help", new AbortController().signal, read);
  expect(reads).toBe(0);
  const result = await conversationOfflineHistory(
    "history",
    new AbortController().signal,
    read,
  );
  expect(reads).toBe(1);
  expect(result.routing.selected).toEqual([]);
  expect(result.resetHistory).toBe(true);
  const controller = new AbortController();
  controller.abort();
  await expect(
    conversationOfflineHistory("history", controller.signal, read),
  ).rejects.toThrow();
  expect(reads).toBe(1);
});
test("compiled saved offline-history command stays controller/local-mode gated", async ({
  request,
}) => {
  const headers = {
    origin: "http://127.0.0.1:3000",
    cookie: fixtureCookieHeader("controller"),
  };
  const result = await request.post("/api/sync/nexus", {
    headers,
    data: { mode: "local", query: "Show saved offline REA inspections" },
  });
  expect(result.status()).toBe(200);
  expect((await result.json()).offlineHistory.records).toEqual([]);
  expect(
    (
      await request.post("/api/sync/nexus", {
        headers,
        data: { mode: "gemini", query: "Show saved offline REA inspections" },
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await request.post("/api/sync/nexus", {
        headers: { ...headers, cookie: fixtureCookieHeader("display") },
        data: { mode: "local", query: "Show saved offline REA inspections" },
      })
    ).status(),
  ).toBe(403);
});
test("conversation renders returned history and exports without another read or inspection", async ({
  page,
  context,
}, info) => {
  await fixtureRole(context);
  let posts = 0,
    reads = 0;
  await page.route("**/api/sync/rea/target/offline-history", (route) => {
    reads++;
    return route.fulfill({ json: history });
  });
  await page.route("**/api/sync/nexus", (route) => {
    if (route.request().method() !== "POST")
      return route.fulfill({
        json: { sources: [], providers: [], sections: 0, localModel: false },
      });
    posts++;
    return route.fulfill({
      json: {
        engine: "Nexus saved offline REA inspections",
        answer: "Historical metadata only.",
        offlineHistory: history,
        sources: [],
        warnings: [],
        resetHistory: true,
        clearRecordReferences: true,
      },
    });
  });
  await page.goto("/nexus");
  await openAssistant(page);
  const drawer = page.getByRole("complementary", {
    name: "Nexus personal assistant",
    exact: true,
  });
  await drawer
    .getByRole("textbox", { name: "Ask Nexus", exact: true })
    .fill("Show saved offline REA inspections");
  await drawer.getByRole("button", { name: "Ask Nexus", exact: true }).click();
  const region = drawer.getByRole("region", {
    name: "Saved offline REA inspections",
    exact: true,
  });
  await expect(region).toContainText("saved-record");
  expect(reads).toBe(0);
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
  expect(exported.sourceSha256).toBe(history.records[0].sourceSha256);
  expect(posts).toBe(1);
  expect(reads).toBe(0);
  expect(
    await region.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);
  await fs.mkdir("artifacts/conversation-offline-history", { recursive: true });
  await region.screenshot({
    path: `artifacts/conversation-offline-history/${info.project.name}.png`,
  });
});
