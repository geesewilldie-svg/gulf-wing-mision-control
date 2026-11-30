import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import { morningBriefSelection } from "../lib/morning-brief-selection";
import { publishMorningSnapshot } from "../lib/server/morning-brief-snapshot";
import { fixtureRole, fixtureCookieHeader } from "./helpers/access";
const brief = {
  version: 1 as const,
  date: "2026-11-09",
  timezone: "America/New_York",
  generatedAt: "2026-11-09T12:00:00.000Z",
  late: true,
  text: "Saved synthetic priority <script>window.__briefExecuted=true</script>",
  sources: ["Synthetic local saved tasks"],
};
test("saved brief selection validates actual dates and timezone without path inputs", () => {
  expect(morningBriefSelection(brief.date, brief.timezone)).toEqual({
    date: brief.date,
    timezone: brief.timezone,
  });
  for (const [date, zone] of [
    ["2026-02-30", "UTC"],
    ["../data", "UTC"],
    ["2026-11-09", "Invalid/Zone"],
    ["2026-11-09", "x".repeat(101)],
  ])
    expect(() => morningBriefSelection(date, zone)).toThrow();
});
test("controller retrieves exact archived snapshot, with no generation for missing/invalid selections", async ({
  request,
}) => {
  const prior = process.env.GW_SYNC_DATA_DIR;
  process.env.GW_SYNC_DATA_DIR = process.env.GW_SYNC_TEST_ROOT;
  try {
    await publishMorningSnapshot(brief);
  } finally {
    if (prior === undefined) delete process.env.GW_SYNC_DATA_DIR;
    else process.env.GW_SYNC_DATA_DIR = prior;
  }
  const headers = { cookie: fixtureCookieHeader("controller") },
    route = "/api/sync/brief/morning/snapshot";
  const read = await request.get(route, {
    headers,
    params: { date: brief.date, timezone: brief.timezone },
  });
  expect(read.status()).toBe(200);
  expect((await read.json()).brief).toEqual(brief);
  expect(
    (
      await request.get(route, {
        headers: { cookie: fixtureCookieHeader("display") },
        params: { date: brief.date, timezone: brief.timezone },
      })
    ).status(),
  ).toBe(403);
  const absent = await request.get(route, {
    headers,
    params: { date: "2026-11-08", timezone: brief.timezone },
  });
  expect((await absent.json()).brief).toBeNull();
  expect(
    (
      await request.get(
        route + "?date=2026-11-09&date=2026-11-10&timezone=UTC",
        { headers },
      )
    ).status(),
  ).toBe(400);
  expect(
    (
      await request.get(route, {
        headers,
        params: { date: "2026-02-30", timezone: "UTC" },
      })
    ).status(),
  ).toBe(400);
  expect(
    (
      await request.get(route, {
        headers,
        params: { date: brief.date, timezone: "UTC", generate: "true" },
      })
    ).status(),
  ).toBe(400);
});
test("desktop/phone saved brief view is explicit, inert and clears after selection changes", async ({
  page,
  context,
}, info) => {
  await fixtureRole(context);
  let reads = 0,
    generations = 0;
  await page.route("**/api/sync/brief/morning", (route) => {
    if (route.request().method() === "POST") generations++;
    return route.fulfill({ json: { brief: null } });
  });
  await page.route("**/api/sync/brief/morning/snapshot?**", (route) => {
    reads++;
    const params = new URL(route.request().url()).searchParams;
    return route.fulfill({
      json: {
        brief:
          params.get("date") === brief.date &&
          params.get("timezone") === brief.timezone
            ? brief
            : null,
      },
    });
  });
  const initialMorning=page.waitForResponse(response=>new URL(response.url()).pathname === "/api/sync/brief/morning");
  await page.goto("/nexus");
  await initialMorning;
  await page.getByRole("button", { name: "Daily brief", exact: true }).click();
  const reader = page.getByRole("region", {
    name: "Review a saved morning brief",
    exact: true,
  });
  await expect(reader).toBeVisible();
  expect(reads).toBe(0);
  const date = reader.getByLabel("Saved morning brief date", { exact: true });
  await date.fill(brief.date);
  await reader
    .getByLabel("Saved morning brief timezone", { exact: true })
    .fill(brief.timezone);
  const before = generations;
  await reader
    .getByRole("button", { name: "Open saved morning brief", exact: true })
    .click();
  const result = reader.getByRole("region", {
    name: "Saved morning brief snapshot",
    exact: true,
  });
  await expect(result.getByRole("textbox")).toHaveValue(brief.text);
  expect(generations).toBe(before);
  expect(reads).toBe(1);
  expect(
    await page.evaluate(() => Reflect.get(window, "__briefExecuted")),
  ).toBeUndefined();
  expect(
    await reader.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);
  await fs.mkdir("artifacts/saved-morning-brief", { recursive: true });
  await reader.screenshot({
    path: `artifacts/saved-morning-brief/${info.project.name}.png`,
  });
  await date.fill("2026-11-08");
  await expect(result).toHaveCount(0);
  await reader
    .getByRole("button", { name: "Open saved morning brief", exact: true })
    .click();
  await expect(reader).toContainText("No dated snapshot was found");
});
