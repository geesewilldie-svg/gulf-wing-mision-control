import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import { offlineSourceIntent } from "../lib/offline-source-intent";
import { conversationOfflineSource } from "../lib/server/conversation-offline-source";
import { reaOfflineExport } from "../lib/rea-offline-export";
import { fixtureRole, fixtureCookieHeader } from "./helpers/access";
import { openAssistant } from "./helpers/assistant";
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
  notice: "Offline inert source snapshot only; no live browser navigation.",
};
test("explicit grammar and no-effect help; one pipeline invocation; export excludes body and extras", async () => {
  expect(
    offlineSourceIntent(
      "Nexus, please inspect offline snapshot https://example.com/path",
    ),
  ).toEqual({ url: snapshot.url });
  for (const text of [
    "Inspect offline snapshot https://localhost/",
    "Inspect offline snapshot https://example.com/?secret=1",
    "Inspect offline snapshot https://example.com/path and run scripts",
  ])
    expect(offlineSourceIntent(text)).toEqual({ help: true });
  expect(offlineSourceIntent("Tell me about offline snapshots")).toBeNull();
  let calls = 0;
  const inspect = async (url: unknown, signal: AbortSignal) => {
    calls++;
    expect(url).toBe(snapshot.url);
    expect(signal.aborted).toBe(false);
    return { snapshot, page: { text: "PRIVATE_BODY" } } as any;
  };
  await conversationOfflineSource(
    { help: true },
    new AbortController().signal,
    inspect,
  );
  expect(calls).toBe(0);
  const result = await conversationOfflineSource(
    { url: snapshot.url },
    new AbortController().signal,
    inspect,
  );
  expect(calls).toBe(1);
  expect(result.routing.selected).toEqual([]);
  expect(result.resetHistory).toBe(true);
  expect(result.answer).not.toContain("PRIVATE_BODY");
  const exported = reaOfflineExport({
    ...snapshot,
    text: "PRIVATE_BODY",
    rawArtifact: "PRIVATE_ARTIFACT",
  } as any);
  expect(JSON.stringify(exported)).not.toContain("PRIVATE_BODY");
  expect(JSON.stringify(exported)).not.toContain("PRIVATE_ARTIFACT");
  expect(exported.evidenceId).toBe(snapshot.evidenceId);
});
test("compiled conversation gates external/display modes and keeps malformed targets no-effect", async ({
  request,
}) => {
  const headers = {
    origin: "http://127.0.0.1:3000",
    cookie: fixtureCookieHeader("controller"),
  };
  const help = await request.post("/api/sync/nexus", {
    headers,
    data: {
      mode: "local",
      query: "Inspect offline snapshot https://localhost/",
    },
  });
  expect(help.status()).toBe(200);
  expect((await help.json()).answer).toContain("one exact");
  expect(
    (
      await request.post("/api/sync/nexus", {
        headers,
        data: {
          mode: "gemini",
          query: "Inspect offline snapshot https://example.com/",
        },
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await request.post("/api/sync/nexus", {
        headers: { ...headers, cookie: fixtureCookieHeader("display") },
        data: {
          mode: "local",
          query: "Inspect offline snapshot https://example.com/",
        },
      })
    ).status(),
  ).toBe(403);
});
test("conversation shows/export current offline metadata with no repeated server operation", async ({
  page,
  context,
}, info) => {
  await fixtureRole(context);
  let posts = 0;
  await page.route("**/api/sync/nexus", (route) => {
    if (route.request().method() !== "POST")
      return route.fulfill({
        json: { sources: [], providers: [], sections: 0, localModel: false },
      });
    posts++;
    return route.fulfill({
      json: {
        engine: "Nexus offline REA source inspection",
        answer: "Offline source inspected.",
        offlineSnapshot: snapshot,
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
    .fill("Inspect offline snapshot https://example.com/path");
  await drawer.getByRole("button", { name: "Ask Nexus", exact: true }).click();
  const region = drawer.getByRole("region", {
    name: "REA offline snapshot result",
  });
  await expect(region).toContainText(snapshot.url);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    region
      .getByRole("button", {
        name: "Download offline REA metadata",
        exact: true,
      })
      .click(),
  ]);
  expect(download.suggestedFilename()).toBe(
    "nexus-rea-offline-source-observation.json",
  );
  const result = JSON.parse(
    await fs.readFile((await download.path())!, "utf8"),
  );
  expect(result.sourceSha256).toBe(snapshot.sourceSha256);
  expect(result.evidenceId).toBe(snapshot.evidenceId);
  expect(result.limitations).toContain("No source body");
  expect(posts).toBe(1);
  expect(
    await region.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);
  await fs.mkdir("artifacts/conversation-offline-source", { recursive: true });
  await region.screenshot({
    path: `artifacts/conversation-offline-source/${info.project.name}.png`,
  });
});
