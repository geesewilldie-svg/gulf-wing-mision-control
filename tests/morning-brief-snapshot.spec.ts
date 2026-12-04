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
import {
  dismissCurrentMorningBrief,
  morningDisplayStatus,
} from "../lib/server/morning-brief-dismissal";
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

test("legacy latest brief is bounded, projected and adopted without recomposition", async () =>
  isolated(async (dir) => {
    const file = path.join(dir, "morning-brief.json");
    await fs.writeFile(
      file,
      JSON.stringify({ ...brief, unexpected: "omit this" }),
    );
    expect(await readMorning(new Date("2026-11-09T14:00:00Z"))).toEqual(brief);
    await fs.writeFile(
      path.join(dir, "daily-brief.json"),
      JSON.stringify({
        ...defaultBriefSettings(),
        enabled: true,
        timezone: brief.timezone,
      }),
    );
    expect(await buildMorning(new Date("2026-11-09T14:00:00Z"))).toEqual(brief);
    expect(await readMorningSnapshot(brief.date, brief.timezone)).toEqual(
      brief,
    );
  }));

test("invalid and oversized legacy data stays intact and is never adopted", async () =>
  isolated(async (dir) => {
    const file = path.join(dir, "morning-brief.json");
    await fs.writeFile(
      path.join(dir, "daily-brief.json"),
      JSON.stringify({
        ...defaultBriefSettings(),
        enabled: true,
        timezone: brief.timezone,
      }),
    );
    for (const content of [
      "not json",
      JSON.stringify({ ...brief, sources: null }),
      JSON.stringify({ ...brief, generatedAt: "invalid" }),
      JSON.stringify({ ...brief, date: "2026-02-30" }),
      JSON.stringify({ ...brief, timezone: "invalid/timezone" }),
      JSON.stringify({ ...brief, late: "yes" }),
      " ".repeat(300001),
    ]) {
      await fs.writeFile(file, content);
      await expect(
        readMorning(new Date("2026-11-09T14:00:00Z")),
      ).rejects.toMatchObject({ status: 503 });
      await expect(
        buildMorning(new Date("2026-11-09T14:00:00Z")),
      ).rejects.toMatchObject({ status: 503 });
      expect(await fs.readFile(file, "utf8")).toBe(content);
      expect(await readMorningSnapshot(brief.date, brief.timezone)).toBeNull();
    }
  }));

test("legacy symlinks are refused while a valid dated snapshot survives corrupt latest data", async () =>
  isolated(async (dir) => {
    const file = path.join(dir, "morning-brief.json"),
      target = path.join(dir, "other.json");
    await fs.writeFile(target, JSON.stringify(brief));
    await fs.symlink(target, file);
    await expect(
      readMorning(new Date("2026-11-09T14:00:00Z")),
    ).rejects.toMatchObject({ status: 503 });
    expect((await fs.lstat(file)).isSymbolicLink()).toBe(true);
    await fs.unlink(file);
    await fs.writeFile(file, "corrupt latest");
    await fs.writeFile(
      path.join(dir, "daily-brief.json"),
      JSON.stringify({
        ...defaultBriefSettings(),
        enabled: true,
        timezone: brief.timezone,
      }),
    );
    await publishMorningSnapshot(brief);
    expect(await readMorning(new Date("2026-11-09T14:00:00Z"))).toEqual(brief);
    expect(await buildMorning(new Date("2026-11-09T14:00:00Z"))).toEqual(brief);
    expect(await fs.readFile(file, "utf8")).toBe("corrupt latest");
  }));

test("paired-controller dismissal has one durable receipt for the exact snapshot", async () =>
  isolated(async (dir) => {
    const settingsFile = path.join(dir, "daily-brief.json");
    await fs.writeFile(
      settingsFile,
      JSON.stringify({ ...defaultBriefSettings(), timezone: brief.timezone }),
    );
    const now = new Date("2026-11-09T13:00:00Z");
    const original = await publishMorningSnapshot(brief);
    const before = await morningDisplayStatus(original);
    expect(before).toMatchObject({ available: true, dismissedAt: null });
    const hash = before!.snapshotHash;
    const saved = await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        dismissCurrentMorningBrief(hash, new Date(now.getTime() + index)),
      ),
    );
    expect(
      saved.every((receipt) => receipt.dismissedAt === saved[0].dismissedAt),
    ).toBe(true);
    expect(await morningDisplayStatus(original)).toMatchObject({
      dismissedAt: saved[0].dismissedAt,
    });
    expect(await readMorningSnapshot(brief.date, brief.timezone)).toEqual(
      original,
    );
    const receipts = path.join(dir, "morning-brief-dismissals");
    expect(await fs.readdir(receipts)).toEqual([hash + ".json"]);
    expect(
      await fs.readFile(path.join(receipts, hash + ".json"), "utf8"),
    ).not.toContain(brief.text);

    const nextDay = new Date("2026-11-10T13:00:00Z");
    await expect(dismissCurrentMorningBrief(hash, nextDay)).rejects.toThrow(
      "current morning brief changed",
    );
    const otherZone = await publishMorningSnapshot({
      ...brief,
      timezone: "UTC",
    });
    await fs.writeFile(
      settingsFile,
      JSON.stringify({ ...defaultBriefSettings(), timezone: "UTC" }),
    );
    await expect(dismissCurrentMorningBrief(hash, now)).rejects.toThrow(
      "current morning brief changed",
    );
    expect(await morningDisplayStatus(otherZone)).toMatchObject({
      dismissedAt: null,
    });
    expect(
      await morningDisplayStatus({ ...brief, text: "Different snapshot" }),
    ).toMatchObject({ dismissedAt: null });
  }));

test("a damaged dismissal receipt leaves the brief visible and existing bytes intact", async () =>
  isolated(async (dir) => {
    await fs.writeFile(
      path.join(dir, "daily-brief.json"),
      JSON.stringify({
        ...defaultBriefSettings(),
        timezone: brief.timezone,
      }),
    );
    await publishMorningSnapshot(brief);
    const { snapshotHash } = (await morningDisplayStatus(brief))!;
    const now = new Date("2026-11-09T13:00:00Z");
    await dismissCurrentMorningBrief(snapshotHash, now);
    const receiptFile = path.join(
      dir,
      "morning-brief-dismissals",
      snapshotHash + ".json",
    );
    await fs.writeFile(receiptFile, "damaged receipt");
    expect(await morningDisplayStatus(brief)).toEqual({
      snapshotHash,
      available: false,
      dismissedAt: null,
    });
    await expect(dismissCurrentMorningBrief(snapshotHash, now)).rejects.toThrow(
      "dismissal could not be verified",
    );
    expect(await fs.readFile(receiptFile, "utf8")).toBe("damaged receipt");
    expect(await readMorningSnapshot(brief.date, brief.timezone)).toEqual(
      brief,
    );
  }));
