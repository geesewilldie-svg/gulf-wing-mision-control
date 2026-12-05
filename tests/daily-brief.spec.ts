import { fixtureRole, fixtureCookieHeader } from "./helpers/access";
import type { MorningScheduleStatus } from "../lib/server/morning-brief";
import { test, expect } from "@playwright/test";
import {
  defaultBriefSettings,
  validBriefSettings,
  composeBrief,
  zonedInstant,
} from "../lib/daily-brief";
test("timezone respects New York daylight saving and rejects unavailable local times", () => {
  expect(zonedInstant("2026-11-02", "05:00", "America/New_York")).toBe(
    "2026-11-02T10:00:00.000Z",
  );
  expect(zonedInstant("2026-07-06", "05:00", "America/New_York")).toBe(
    "2026-07-06T09:00:00.000Z",
  );
  expect(() =>
    zonedInstant("2026-03-08", "02:30", "America/New_York"),
  ).toThrow();
});
test("real priorities exclude completed tasks; calendar overlaps and admin remain proposals", () => {
  const s = defaultBriefSettings();
  s.tasks = [
    {
      id: "a",
      title: "Prepare owner proposal",
      due: "2026-11-09",
      priority: "High",
      done: false,
    },
    {
      id: "b",
      title: "Already finished",
      due: "2026-11-01",
      priority: "High",
      done: true,
    },
  ];
  const events = [
    {
      id: "a",
      title: "Routine inbox admin",
      start: "2026-11-09T13:00:00Z",
      end: "2026-11-09T14:00:00Z",
      allDay: false,
      people: ["Owner"],
      prep: "Review notes",
      calendar: "primary",
    },
    {
      id: "b",
      title: "Owner meeting",
      start: "2026-11-09T13:30:00Z",
      end: "2026-11-09T14:30:00Z",
      allDay: false,
      people: [],
      prep: "",
      calendar: "primary",
    },
  ];
  const b = composeBrief(s, events, new Date("2026-11-09T10:00:00Z"));
  expect(b.conflicts).toBe(1);
  expect(b.adminIntrusions).toBe(1);
  expect(b.text).toContain("WEEK AHEAD");
  expect(b.text).toContain("Prepare owner proposal");
  expect(b.text).not.toContain("Already finished");
  expect(b.text).toContain("no events changed");
});
test("malformed tasks are rejected and local scheduling can be enabled", () => {
  expect(
    validBriefSettings({ ...defaultBriefSettings(), enabled: true }).enabled,
  ).toBe(true);
  expect(() =>
    validBriefSettings({
      ...defaultBriefSettings(),
      tasks: [
        {
          id: "a",
          title: "Bad date",
          due: "2026-02-30",
          done: false,
          priority: "High",
        },
      ],
    }),
  ).toThrow();
});
test("legacy settings default to 05:00 and explicit weekday times are validated", () => {
  const { morningTime: _legacyField, ...legacy } = defaultBriefSettings();
  expect(validBriefSettings(legacy).morningTime).toBe("05:00");
  expect(
    validBriefSettings({ ...legacy, morningTime: "19:30" }).morningTime,
  ).toBe("19:30");
  for (const morningTime of ["24:00", "7:15", "07:15:00", "", null])
    expect(() => validBriefSettings({ ...legacy, morningTime })).toThrow(
      "weekday brief time",
    );
});

test("private tasks persist, stale saves fail and display access is denied", async ({
  context,
  playwright,
  baseURL,
}) => {
  const request = context.request;
  expect((await request.get("/api/sync/brief")).status()).toBe(401);
  await fixtureRole(context, "controller");
  const settings = await (await request.get("/api/sync/brief")).json();
  const next = {
    ...settings,
    morningTime: "06:45",
    tasks: [
      {
        id: "real",
        title: "Prepare real proposal",
        due: "",
        done: false,
        priority: "High",
      },
    ],
  };
  expect((await request.put("/api/sync/brief", { data: next })).status()).toBe(
    200,
  );
  expect((await request.put("/api/sync/brief", { data: next })).status()).toBe(
    409,
  );
  expect(
    (await (await request.get("/api/sync/brief")).json()).tasks[0].title,
  ).toBe("Prepare real proposal");
  const saved = await (await request.get("/api/sync/brief")).json();
  const { morningTime, ...legacyClient } = saved;
  expect(morningTime).toBe("06:45");
  const legacySave = await request.put("/api/sync/brief", {
    data: legacyClient,
  });
  expect(legacySave.status()).toBe(200);
  expect((await legacySave.json()).morningTime).toBe("06:45");
  const display = await playwright.request.newContext({
    baseURL,
    extraHTTPHeaders: { Cookie: fixtureCookieHeader("display") },
  });

  expect((await display.get("/api/sync/brief")).status()).toBe(403);
  await display.dispose();
});

test("daily brief task controls work on the Nexus page", async ({
  page,
  context,
}, testInfo) => {
  const taskTitle = "Synthetic brief task on " + testInfo.project.name;
  await fixtureRole(context, "controller");
  await page.goto("/nexus");
  await page.getByRole("button", { name: "Daily brief", exact: true }).click();
  await page.getByLabel("Weekday brief time", { exact: true }).fill("07:15");
  await page.getByLabel("New real task").fill(taskTitle);
  await page.getByRole("button", { name: "Add task", exact: true }).click();
  await page
    .getByRole("button", { name: "Save tasks and preferences" })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Saved on your laptop" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Preview task brief" }).click();
  await expect(page.locator("pre")).toContainText(taskTitle);
  await expect(page.locator("pre")).toContainText("07:15 target");
  await expect(page.locator("pre")).toContainText(
    "Google Calendar is not connected",
  );
  await page.reload();
  await page.getByRole("button", { name: "Daily brief", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: taskTitle })).toBeVisible();
  await expect(
    page.getByLabel("Weekday brief time", { exact: true }),
  ).toHaveValue("07:15");
});

test("saved schedule status refreshes after saving and when the controller returns", async ({
  page,
  context,
}) => {
  await fixtureRole(context);
  let status: MorningScheduleStatus = {
    date: "2026-11-09",
    timezone: "America/New_York",
    targetTime: "07:15",
    checkedAt: "2026-11-09T10:00:00.000Z",
    state: "scheduled",
    nextDate: "2026-11-09",
    snapshot: null,
    automaticCheck: null,
  };
  await page.route("**/api/sync/brief/morning/status", (route) =>
    route.fulfill({ json: status }),
  );
  await page.goto("/nexus");
  await page.getByRole("button", { name: "Daily brief", exact: true }).click();
  const section = page.getByRole("region", {
    name: "Saved morning brief schedule",
  });
  await expect(section.getByRole("status")).toHaveText(
    "Today’s brief is waiting for its scheduled time.",
  );
  await expect(section.getByText(/Next target.*7:15/)).toBeVisible();
  await page.getByLabel("Weekday brief time", { exact: true }).fill("08:30");
  await expect(section.getByText(/Next target.*7:15/)).toBeVisible();
  status = { ...status, targetTime: "08:30" };
  await page
    .getByRole("button", { name: "Save tasks and preferences" })
    .click();
  await expect(section.getByText(/Next target.*8:30/)).toBeVisible();

  status = {
    ...status,
    state: "due",
    checkedAt: "2026-11-09T14:00:00.000Z",
    nextDate: "2026-11-10",
    automaticCheck: { state: "failed", at: "2026-11-09T13:59:00.000Z" },
  };
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(section.getByRole("status")).toHaveText(
    "Today’s brief is due and still waiting to be saved.",
  );
  await expect(section.getByText(/Next target.*Tuesday.*8:30/)).toBeVisible();
  await expect(
    section.getByText(/Automatic check could not finish at/),
  ).toBeVisible();
  await expect(
    section.locator("time").filter({ hasText: "Tuesday" }),
  ).toHaveAttribute("datetime", "2026-11-10T08:30");
});
