import { pageSourceReport } from "../lib/server/page-source-report";
import { test, expect } from "@playwright/test";
import { pageSourceIntent } from "../lib/page-source-intent";
import { conversationPageSource } from "../lib/server/conversation-page-source";
import { fixtureRole, fixtureCookieHeader } from "./helpers/access";
import { openAssistant } from "./helpers/assistant";
import fs from "node:fs/promises";
const observation = {
  version: 1 as const,
  url: "https://example.com/path",
  origin: "https://example.com",
  hostname: "example.com",
  checkedAt: "2026-11-28T12:00:00.000Z",
  state: "page-observed" as const,
  executionReady: false as const,
  text: "<script>window.__sourceRan=true</script>",
  bytes: 40,
  mediaType: "text/html",
  notice: "Untrusted source; no browser execution.",
  report: pageSourceReport(
    "<title>Conversation example</title><h1>Local report</h1>",
    "text/html",
  ),
};
test("exact command validates URL and refuses additional instructions", () => {
  expect(
    pageSourceIntent(
      "Nexus, please inspect page source https://example.com/path",
    ),
  ).toEqual({ url: observation.url });
  for (const query of [
    "Inspect page source",
    "Inspect page source https://localhost/",
    "Inspect page source https://example.com/?secret=1",
    "Inspect page source https://example.com/ then execute it",
  ])
    expect(pageSourceIntent(query)).toEqual({ help: true });
  expect(pageSourceIntent("Tell me how to inspect page source")).toBeNull();
});
test("conversation invokes one bounded inspection without owner context and help has no effect", async () => {
  let calls = 0;
  const inspect = async (url: unknown, signal: AbortSignal) => {
    calls++;
    expect(url).toBe(observation.url);
    expect(signal.aborted).toBe(false);
    return observation;
  };
  const help = await conversationPageSource(
    { help: true },
    new AbortController().signal,
    inspect,
  );
  expect(calls).toBe(0);
  expect(help.answer).toContain("one exact");
  const result = await conversationPageSource(
    { url: observation.url },
    new AbortController().signal,
    inspect,
  );
  expect(calls).toBe(1);
  expect("pageObservation" in result && result.pageObservation).toEqual(
    observation,
  );
  expect(result.routing.selected).toEqual([]);
  expect(result.resetHistory).toBe(true);
  const controller = new AbortController();
  controller.abort();
  await expect(
    conversationPageSource(
      { url: observation.url },
      controller.signal,
      inspect,
    ),
  ).rejects.toThrow();
  expect(calls).toBe(1);
});
test("compiled conversation gates mode/access and handles malformed target locally", async ({
  request,
}) => {
  const headers = {
    origin: "http://127.0.0.1:3000",
    cookie: fixtureCookieHeader("controller"),
  };
  const help = await request.post("/api/sync/nexus", {
    headers,
    data: { query: "Inspect page source https://localhost/", mode: "local" },
  });
  expect(help.status()).toBe(200);
  expect((await help.json()).answer).toContain("one exact");
  const external = await request.post("/api/sync/nexus", {
    headers,
    data: {
      query: "Inspect page source https://example.com/path",
      mode: "gemini",
    },
  });
  expect(external.status()).toBe(403);
  const display = await request.post("/api/sync/nexus", {
    headers: { ...headers, cookie: fixtureCookieHeader("display") },
    data: {
      query: "Inspect page source https://example.com/path",
      mode: "local",
    },
  });
  expect(display.status()).toBe(403);
});
test("conversation source is inert, fits both layouts and is not automatically repeated", async ({
  page,
  context,
}, info) => {
  await fixtureRole(context);
  let calls = 0;
  await page.route("**/api/sync/nexus", (route) => {
    if (route.request().method() !== "POST")
      return route.fulfill({
        json: { sources: [], providers: [], sections: 0, localModel: false },
      });
    calls++;
    return route.fulfill({
      json: {
        engine: "Nexus bounded page source",
        answer: "Observed source without execution.",
        pageObservation: observation,
        sources: [],
        warnings: [],
        resetHistory: true,
        clearRecordReferences: true,
        routing: { mode: "local", selected: [], reason: "Bounded GET" },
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
    .fill("Inspect page source https://example.com/path");
  await drawer.getByRole("button", { name: "Ask Nexus", exact: true }).click();
  const region = drawer.getByRole("region", {
    name: "Conversation page-source observation",
  });
  await expect(region.getByRole("textbox")).toHaveValue(observation.text);
  await expect(region).toContainText("Conversation example");
  expect(
    await page.evaluate(() => Reflect.get(window, "__sourceRan")),
  ).toBeUndefined();
  expect(await region.locator("script,iframe,img").count()).toBe(0);
  expect(
    await region.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);
  expect(calls).toBe(1);
  await fs.mkdir("artifacts/conversation-page-source", { recursive: true });
  await region.screenshot({
    path: `artifacts/conversation-page-source/${info.project.name}.png`,
  });
});
