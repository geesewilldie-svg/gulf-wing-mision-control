import { fixtureRole, fixtureCookieHeader } from "./helpers/access";
import { test, expect } from "@playwright/test";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { publishMorningSnapshot } from "../lib/server/morning-brief-snapshot";
import { localParts, defaultBriefSettings } from "../lib/daily-brief";
import {
  buildMorning,
  morningDue,
  readMorning,
} from "../lib/server/morning-brief";
test("weekday scheduler catches up once and preserves a dated snapshot from real tasks", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "nexus-morning-"));
  const old = process.env.GW_SYNC_DATA_DIR;
  process.env.GW_SYNC_DATA_DIR = dir;
  try {
    const settings = {
      ...defaultBriefSettings(),
      enabled: true,
      tasks: [
        {
          id: "a",
          title: "Prepare owner scope",
          due: "2026-11-09",
          priority: "High" as const,
          done: false,
        },
      ],
    };
    await writeFile(
      path.join(dir, "daily-brief.json"),
      JSON.stringify(settings),
    );
    expect(morningDue(settings, new Date("2026-11-09T09:59:00Z"))).toBe(false);
    expect(morningDue(settings, new Date("2026-11-08T12:00:00Z"))).toBe(false);
    const [a, b] = await Promise.all([
      buildMorning(new Date("2026-11-09T12:00:00Z")),
      buildMorning(new Date("2026-11-09T12:01:00Z")),
    ]);
    expect(a?.text).toContain("Prepare owner scope");
    expect(a?.text).toContain("Calendar unavailable");
    expect(a?.text).not.toContain("No timed overlaps");
    expect(a?.late).toBe(true);
    expect(a).toEqual(b);
    expect(await buildMorning(new Date("2026-11-10T10:00:00Z"))).toMatchObject({
      date: "2026-11-10",
      late: false,
    });
    expect(await readMorning(new Date("2026-11-09T12:00:00Z"))).toEqual(a);
  } finally {
    if (old === undefined) delete process.env.GW_SYNC_DATA_DIR;
    else process.env.GW_SYNC_DATA_DIR = old;
    await rm(dir, { recursive: true, force: true });
  }
});
test("morning API requires controller and same-origin writes", async ({
  context,
}) => {
  const request = context.request;
  expect((await request.post("/api/sync/brief/morning")).status()).toBe(401);
  await fixtureRole(context, "display");
  expect((await request.get("/api/sync/brief/morning")).status()).toBe(403);
  await fixtureRole(context, "controller");
  expect(
    (
      await request.post("/api/sync/brief/morning", {
        headers: { Origin: "https://untrusted.example" },
      })
    ).status(),
  ).toBe(403);
});

test("opening Nexus shows a saved brief and dismissal survives reload on this device", async ({
  page,
  context,
}) => {
  await fixtureRole(context, "controller");
  await page.route("**/api/sync/brief/morning", (route) =>
    route.fulfill({
      json: {
        brief: {
          version: 1,
          date: "2026-11-09",
          timezone: "America/New_York",
          generatedAt: "2026-11-09T10:00:00Z",
          late: false,
          text: "Synthetic morning briefing",
          sources: ["Synthetic test fixture"],
        },
      },
    }),
  );
  await page.goto("/nexus");
  await expect(
    page.getByRole("heading", { name: "Your morning brief · 2026-11-09" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Dismiss for today on this device" })
    .click();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Your morning brief · 2026-11-09" }),
  ).not.toBeVisible();
});

test("shared morning dismissal reaches another paired controller and stays in history", async ({
  page,
  context,
  browser,
  request,
  baseURL,
}, testInfo) => {
  const now = new Date();
  const timezone = testInfo.project.name === "mobile" ? "Etc/UTC" : "UTC";
  const date = localParts(now, timezone).date;
  const brief = {
    version: 1 as const,
    date,
    timezone,
    generatedAt: now.toISOString(),
    late: true,
    targetTime: "07:15",
    text: "Synthetic shared morning briefing",
    sources: ["Synthetic fixture"],
  };
  const root = process.env.GW_SYNC_TEST_ROOT!;
  const file = path.join(root, "daily-brief.json");
  const previous = await readFile(file).catch((error) => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  const old = process.env.GW_SYNC_DATA_DIR;
  process.env.GW_SYNC_DATA_DIR = root;
  try {
    await publishMorningSnapshot(brief);
  } finally {
    if (old === undefined) delete process.env.GW_SYNC_DATA_DIR;
    else process.env.GW_SYNC_DATA_DIR = old;
  }
  const second = await browser.newContext({ baseURL });
  try {
    await writeFile(
      file,
      JSON.stringify({ ...defaultBriefSettings(), enabled: false, timezone }),
    );
    const endpoint = "/api/sync/brief/morning/dismissal";
    expect((await request.post(endpoint, { data: {} })).status()).toBe(401);
    expect(
      (
        await request.post(endpoint, {
          data: {},
          headers: { cookie: fixtureCookieHeader("display") },
        })
      ).status(),
    ).toBe(403);
    await fixtureRole(context);
    await fixtureRole(second);
    const read = await context.request.get("/api/sync/brief/morning");
    const { display } = await read.json();
    expect(display).toMatchObject({ available: true, dismissedAt: null });
    expect(
      (
        await context.request.post(endpoint, {
          headers: { Origin: "https://outside.invalid" },
          data: { snapshotHash: display.snapshotHash },
        })
      ).status(),
    ).toBe(403);

    // Use the real saved-response endpoint regardless of the test run's time or weekday.
    for (const controller of [context, second])
      await controller.route("**/api/sync/brief/morning", (route) =>
        route.continue({ method: "GET" }),
      );
    const otherPage = await second.newPage();
    const heading = { name: "Your morning brief · " + date };
    await page.bringToFront();
    await page.goto("/nexus");
    await expect(page.getByRole("heading", heading)).toBeVisible();
    await otherPage.bringToFront();
    await otherPage.goto("/nexus");
    await expect(otherPage.getByRole("heading", heading)).toBeVisible();

    await page
      .getByRole("button", { name: "Dismiss on paired controllers" })
      .click();
    await expect(
      page.getByText("Morning brief dismissed on paired controllers.", {
        exact: true,
      }),
    ).toBeVisible();
    await otherPage.bringToFront();
    await otherPage.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    await expect(otherPage.getByRole("heading", heading)).toHaveCount(0);

    const after = await (
      await second.request.get("/api/sync/brief/morning")
    ).json();
    expect(after.brief).toEqual(brief);
    expect(after.display.dismissedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    await page
      .getByRole("button", { name: "Daily brief", exact: true })
      .click();
    const history = page.getByRole("region", {
      name: "Review a saved morning brief",
    });
    await expect(
      history.getByLabel("Saved morning brief timezone"),
    ).toHaveValue(timezone);
    await history.getByLabel("Saved morning brief date").fill(date);
    await history
      .getByRole("button", { name: "Open saved morning brief" })
      .click();
    await expect(history.getByText(/Target 07:15/)).toBeVisible();
    await expect(
      history.getByText(/Dismissed on paired controllers/),
    ).toBeVisible();
    await expect(history.getByLabel("Saved morning brief text")).toHaveValue(
      brief.text,
    );
  } finally {
    await second.close();
    if (previous) await writeFile(file, previous);
    else await rm(file, { force: true });
  }
});

test("morning schedule status requires a paired controller and exposes no private brief text", async ({
  context,
}) => {
  const endpoint = "/api/sync/brief/morning/status";
  const request = context.request;
  expect((await request.get(endpoint)).status()).toBe(401);
  await fixtureRole(context, "display");
  expect((await request.get(endpoint)).status()).toBe(403);
  await fixtureRole(context, "controller");
  const result = await request.get(endpoint);
  expect(result.status()).toBe(200);
  const status = await result.json();
  expect(status).toHaveProperty("checkedAt");
  expect(status.automaticCheck).toMatchObject({
    state: expect.stringMatching(/^(running|saved|idle|failed)$/),
    at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
  });
  expect(status).not.toHaveProperty("text");
  expect(status).not.toHaveProperty("sources");
  if (status.snapshot) {
    expect(
      Object.keys(status.snapshot).every((key) =>
        ["generatedAt", "targetTime", "late"].includes(key),
      ),
    ).toBe(true);
  }
  expect((await request.post(endpoint)).status()).toBe(405);
});
