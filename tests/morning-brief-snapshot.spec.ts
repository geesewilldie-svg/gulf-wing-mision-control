import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  publishMorningSnapshot,
  readMorningSnapshot,
} from "../lib/server/morning-brief-snapshot";
import {
  buildMorning,
  readMorning,
  morningDue,
  type MorningBrief,
} from "../lib/server/morning-brief";
import { defaultBriefSettings } from "../lib/daily-brief";
async function isolated(run: (dir: string) => Promise<void>) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "morning-snapshot-")),
    prior = process.env.GW_SYNC_DATA_DIR;
  process.env.GW_SYNC_DATA_DIR = dir;
  try {
    await run(dir);
  } finally {
    if (prior === undefined) delete process.env.GW_SYNC_DATA_DIR;
    else process.env.GW_SYNC_DATA_DIR = prior;
    await fs.rm(dir, { recursive: true, force: true });
  }
}
const brief: MorningBrief = {
  version: 1,
  date: "2026-11-09",
  timezone: "America/New_York",
  generatedAt: "2026-11-09T12:00:00.000Z",
  late: true,
  text: "First daily snapshot",
  sources: ["Synthetic local fixture"],
};
test("concurrent publication returns one immutable snapshot and preserves corrupt existing bytes", async () =>
  isolated(async (dir) => {
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        publishMorningSnapshot({ ...brief, text: "Candidate " + i }),
      ),
    );
    expect(results.every((result) => result.text === results[0].text)).toBe(
      true,
    );
    const files = await fs.readdir(path.join(dir, "morning-brief-snapshots"));
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^[a-f0-9]{64}\.json$/);
    expect(
      await publishMorningSnapshot({ ...brief, text: "Replacement attempt" }),
    ).toEqual(results[0]);
    const file = path.join(dir, "morning-brief-snapshots", files[0]);
    await fs.writeFile(file, "corrupt retained data");
    await expect(
      readMorningSnapshot(brief.date, brief.timezone),
    ).rejects.toMatchObject({ status: 503 });
    await expect(publishMorningSnapshot(brief)).rejects.toMatchObject({
      status: 503,
    });
    expect(await fs.readFile(file, "utf8")).toBe("corrupt retained data");
  }));
test("later days and timezone round trips recover the original local-day brief", async () =>
  isolated(async (dir) => {
    const now = new Date("2026-11-09T14:00:00Z"),
      settings = {
        ...defaultBriefSettings(),
        enabled: true,
        tasks: [
          {
            id: "fixture",
            title: "Original priority",
            due: "2026-11-09",
            priority: "High" as const,
            done: false,
          },
        ],
      };
    const save = async (value: unknown) =>
      fs.writeFile(path.join(dir, "daily-brief.json"), JSON.stringify(value));
    await save(settings);
    const first = await buildMorning(now);
    expect(first?.text).toContain("Original priority");
    await save({ ...settings, timezone: "UTC", tasks: [] });
    const utc = await buildMorning(now);
    expect(utc?.timezone).toBe("UTC");
    await save({ ...settings, tasks: [] });
    expect(await buildMorning(now)).toEqual(first);
    expect(await readMorning(now)).toEqual(first);
    await buildMorning(new Date("2026-11-10T14:00:00Z"));
    expect(await readMorningSnapshot("2026-11-09", "America/New_York")).toEqual(
      first,
    );
  }));
test("same-weekday catch-up boundary follows DST timezone offsets and skips weekends", () => {
  const settings = {
    ...defaultBriefSettings(),
    enabled: true,
    timezone: "America/New_York",
  };
  expect(morningDue(settings, new Date("2026-03-09T08:59:00Z"))).toBe(false);
  expect(morningDue(settings, new Date("2026-03-09T09:00:00Z"))).toBe(true);
  expect(morningDue(settings, new Date("2026-11-02T09:59:00Z"))).toBe(false);
  expect(morningDue(settings, new Date("2026-11-02T10:00:00Z"))).toBe(true);
  expect(morningDue(settings, new Date("2026-11-08T15:00:00Z"))).toBe(false);
});
