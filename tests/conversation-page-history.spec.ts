import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import { pageHistoryIntent } from "../lib/page-history-intent";
import { conversationPageHistory } from "../lib/server/conversation-page-history";
import { pageHistoryExport } from "../lib/page-history-export";
import type { PageObservationHistory } from "../lib/page-observation-history";
import { fixtureRole, fixtureCookieHeader } from "./helpers/access";
import { openAssistant } from "./helpers/assistant";
const history: PageObservationHistory = {
  state: "available",
  readAt: "2026-11-29T12:00:00.000Z",
  records: [
    {
      runId: "record",
      url: "https://example.com/path",
      finishedAt: "2026-11-29T11:00:00.000Z",
      bytes: 123,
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
  notice: "Historical metadata only.",
};
test("exact history grammar and local no-effect help; export projects metadata only", async () => {
  expect(pageHistoryIntent("Nexus, please show saved page observations.")).toBe(
    "history",
  );
  expect(
    pageHistoryIntent("Show saved page observations and browse them"),
  ).toBe("help");
  expect(pageHistoryIntent("What is a page observation?")).toBeNull();
  let reads = 0;
  const read = async () => {
    reads++;
    return history;
  };
  await conversationPageHistory("help", new AbortController().signal, read);
  expect(reads).toBe(0);
  const result = await conversationPageHistory(
    "history",
    new AbortController().signal,
    read,
  );
  expect(reads).toBe(1);
  expect(result.routing.selected).toEqual([]);
  expect(result.resetHistory).toBe(true);
  const exported = pageHistoryExport({
    ...history,
    records: [{ ...history.records[0], source: "PRIVATE_BODY" } as any],
  });
  expect(JSON.stringify(exported)).not.toContain("PRIVATE_BODY");
  expect(exported.records[0].url).toBe(history.records[0].url);
  const controller = new AbortController();
  controller.abort();
  await expect(
    conversationPageHistory("history", controller.signal, read),
  ).rejects.toThrow();
  expect(reads).toBe(1);
});
test("compiled conversational history remains local-mode and controller gated", async ({
  request,
}) => {
  const headers = {
    origin: "http://127.0.0.1:3000",
    cookie: fixtureCookieHeader("controller"),
  };
  const local = await request.post("/api/sync/nexus", {
    headers,
    data: { mode: "local", query: "Show saved page observations" },
  });
  expect(local.status()).toBe(200);
  expect((await local.json()).pageHistory.records).toEqual([]);
  const external = await request.post("/api/sync/nexus", {
    headers,
    data: { mode: "gemini", query: "Show saved page observations" },
  });
  expect(external.status()).toBe(403);
  const display = await request.post("/api/sync/nexus", {
    headers: { ...headers, cookie: fixtureCookieHeader("display") },
    data: { mode: "local", query: "Show saved page observations" },
  });
  expect(display.status()).toBe(403);
});
test("conversation renders initial history and downloads metadata without another request", async ({
  page,
  context,
}, info) => {
  await fixtureRole(context);
  let posts = 0,
    reads = 0;
  await page.route("**/api/sync/rea/target/history", (route) => {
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
        engine: "Nexus saved page observations",
        answer: "Saved metadata only.",
        pageHistory: history,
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
    .fill("Show saved page observations");
  await drawer.getByRole("button", { name: "Ask Nexus", exact: true }).click();
  const region = drawer.getByRole("region", {
    name: "Saved page observation metadata",
  });
  await expect(region).toContainText(history.records[0].url);
  expect(reads).toBe(0);
  expect(posts).toBe(1);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    region
      .getByRole("button", {
        name: "Download page history metadata",
        exact: true,
      })
      .click(),
  ]);
  expect(download.suggestedFilename()).toBe(
    "nexus-page-observation-history.json",
  );
  const data = JSON.parse(await fs.readFile((await download.path())!, "utf8"));
  expect(data.records).toEqual(history.records);
  expect(data.limitations).toContain("No source bodies");
  expect(reads).toBe(0);
  expect(posts).toBe(1);
  expect(
    await region.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);
  await fs.mkdir("artifacts/conversation-page-history", { recursive: true });
  await region.screenshot({
    path: `artifacts/conversation-page-history/${info.project.name}.png`,
  });
});
