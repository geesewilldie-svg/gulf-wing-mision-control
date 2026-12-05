import { createHash } from "node:crypto";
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
  readMorningSchedule,
  runScheduledMorning,
  morningDue,
  type MorningBrief,
} from "../lib/server/morning-brief";
import {
  dismissCurrentMorningBrief,
  morningDisplayStatus,
} from "../lib/server/morning-brief-dismissal";
import { serializeBriefSettings } from "../lib/server/brief-store";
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
    const legacyHash = createHash("sha256")
      .update(
        JSON.stringify([
          brief.version,
          brief.date,
          brief.timezone,
          brief.generatedAt,
          brief.late,
          brief.text,
          brief.sources,
        ]),
      )
      .digest("hex");
    expect(hash).toBe(legacyHash);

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

test("a custom weekday target follows DST and keeps the original brief and receipt after edits", async () =>
  isolated(async (dir) => {
    const settings = {
      ...defaultBriefSettings(),
      morningTime: "07:15",
      enabled: true,
    };
    const file = path.join(dir, "daily-brief.json");
    await fs.writeFile(file, JSON.stringify(settings));
    expect(morningDue(settings, new Date("2026-07-06T11:14:00Z"))).toBe(false);
    expect(morningDue(settings, new Date("2026-07-06T11:15:00Z"))).toBe(true);
    expect(await buildMorning(new Date("2026-11-09T12:14:00Z"))).toBeNull();
    const atTarget = new Date("2026-11-09T12:15:00Z");
    const first = await buildMorning(atTarget);
    expect(first).toMatchObject({ targetTime: "07:15", late: false });
    expect(first?.text).toContain("07:15 target");
    const display = (await morningDisplayStatus(first))!;
    const receipt = await dismissCurrentMorningBrief(
      display.snapshotHash,
      atTarget,
    );

    await fs.writeFile(
      file,
      JSON.stringify({ ...settings, revision: 1, morningTime: "08:30" }),
    );
    const unchanged = await buildMorning(new Date("2026-11-09T12:40:00Z"));
    expect(unchanged).toEqual(first);
    expect(await morningDisplayStatus(unchanged)).toMatchObject({
      dismissedAt: receipt.dismissedAt,
    });
    expect(await buildMorning(new Date("2026-11-10T13:29:00Z"))).toBeNull();
    expect(await buildMorning(new Date("2026-11-10T13:32:00Z"))).toMatchObject({
      date: "2026-11-10",
      targetTime: "08:30",
      late: true,
    });
  }));

test("a settings save during composition supersedes the older target before publication", async () =>
  isolated(async (dir) => {
    const file = path.join(dir, "daily-brief.json");
    const settings = { ...defaultBriefSettings(), enabled: true };
    await fs.writeFile(file, JSON.stringify(settings));

    const loaded = Promise.withResolvers<void>();
    const readFile = fs.readFile;
    fs.readFile = new Proxy(readFile, {
      async apply(target, receiver, args) {
        const data = await Reflect.apply(target, receiver, args);
        if (args[0] === file) loaded.resolve();
        return data;
      },
    });
    const update = serializeBriefSettings(async () => {
      await loaded.promise;
      await fs.writeFile(
        file,
        JSON.stringify({ ...settings, revision: 1, morningTime: "07:15" }),
      );
    });
    try {
      expect(await buildMorning(new Date("2026-11-09T10:30:00Z"))).toBeNull();
      expect(
        await readMorningSnapshot("2026-11-09", settings.timezone),
      ).toBeNull();
    } finally {
      fs.readFile = readFile;
      loaded.resolve();
      await update;
    }
    expect(await buildMorning(new Date("2026-11-09T12:16:00Z"))).toMatchObject({
      targetTime: "07:15",
      late: false,
    });
  }));

test("weekday scheduling catches up across a skipped hour and reuses the brief through a repeated hour", async () =>
  isolated(async (dir) => {
    const settings = {
      ...defaultBriefSettings(),
      timezone: "Africa/Cairo",
      enabled: true,
    };
    const file = path.join(dir, "daily-brief.json");
    await fs.writeFile(
      file,
      JSON.stringify({ ...settings, morningTime: "00:30" }),
    );
    // Friday starts at 01:00 when daylight saving skips the midnight hour.
    expect(await buildMorning(new Date("2026-04-23T22:00:00Z"))).toMatchObject({
      date: "2026-04-24",
      targetTime: "00:30",
      late: true,
    });
    await fs.writeFile(
      file,
      JSON.stringify({ ...settings, revision: 1, morningTime: "23:45" }),
    );
    const original = await buildMorning(new Date("2026-10-29T20:45:00Z"));
    expect(original).toMatchObject({
      date: "2026-10-29",
      targetTime: "23:45",
      late: false,
    });
    // Standard time repeats Thursday's 23:00 hour. The earlier snapshot still wins.
    expect(await buildMorning(new Date("2026-10-29T21:30:00Z"))).toEqual(
      original,
    );
    expect(await buildMorning(new Date("2026-10-29T21:45:00Z"))).toEqual(
      original,
    );
  }));

test("schedule status reports delayed and upcoming weekday targets without creating a brief", async () =>
  isolated(async (dir) => {
    const friday = new Date("2026-03-06T12:14:00Z");
    expect(await readMorningSchedule(friday)).toMatchObject({
      state: "paused",
      nextDate: null,
      targetTime: "05:00",
      snapshot: null,
    });
    expect(await fs.readdir(dir)).toEqual([]);

    const file = path.join(dir, "daily-brief.json");
    await fs.writeFile(
      file,
      JSON.stringify({
        ...defaultBriefSettings(),
        enabled: true,
        morningTime: "07:15",
      }),
    );
    expect(await readMorningSchedule(friday)).toMatchObject({
      state: "scheduled",
      date: "2026-03-06",
      nextDate: "2026-03-06",
      timezone: "America/New_York",
      targetTime: "07:15",
    });
    expect(
      await readMorningSchedule(new Date("2026-03-06T12:15:00Z")),
    ).toMatchObject({
      state: "due",
      nextDate: "2026-03-09",
      snapshot: null,
    });
    expect(
      await readMorningSchedule(new Date("2026-03-07T16:00:00Z")),
    ).toMatchObject({
      state: "weekend",
      nextDate: "2026-03-09",
    });
    expect(
      await readMorningSchedule(new Date("2026-03-09T11:14:00Z")),
    ).toMatchObject({
      state: "scheduled",
      nextDate: "2026-03-09",
    });
    expect(await fs.readdir(dir)).toEqual(["daily-brief.json"]);
  }));

test("schedule status reports snapshot metadata and preserves a damaged snapshot", async () =>
  isolated(async (dir) => {
    const file = path.join(dir, "daily-brief.json");
    await fs.writeFile(
      file,
      JSON.stringify({
        ...defaultBriefSettings(),
        enabled: true,
        morningTime: "10:30",
      }),
    );
    const now = new Date("2026-11-09T13:00:00Z");
    const original = await publishMorningSnapshot({
      ...brief,
      targetTime: "05:00",
    });
    const saved = await readMorningSchedule(now);
    expect(saved).toMatchObject({
      state: "saved",
      nextDate: "2026-11-10",
      targetTime: "10:30",
      snapshot: {
        generatedAt: original.generatedAt,
        targetTime: "05:00",
        late: true,
      },
    });
    expect(JSON.stringify(saved)).not.toContain(original.text);
    expect(JSON.stringify(saved)).not.toContain(original.sources[0]);
    const snapshots = path.join(dir, "morning-brief-snapshots");
    const [name] = await fs.readdir(snapshots);
    const target = path.join(snapshots, name);
    await fs.writeFile(target, "damaged dated brief");
    expect(await readMorningSchedule(now)).toMatchObject({
      state: "unavailable",
      nextDate: "2026-11-10",
      snapshot: null,
    });
    expect(await fs.readFile(target, "utf8")).toBe("damaged dated brief");
  }));

test("overlapping live requests share one morning check without updating the timer status", async () =>
  isolated(async () => {
    const before = (await readMorningSchedule()).automaticCheck;
    const first = buildMorning();
    expect(buildMorning()).toBe(first);
    await expect(first).resolves.toBeNull();
    const next = buildMorning();
    expect(next).not.toBe(first);
    await expect(next).resolves.toBeNull();
    expect((await readMorningSchedule()).automaticCheck).toEqual(before);
  }));

test("the automatic check reports progress, suppresses repeated warnings, and recovers", async () =>
  isolated(async (dir) => {
    const settingsFile = path.join(dir, "daily-brief.json");
    const settings = { ...defaultBriefSettings(), enabled: true };
    await fs.writeFile(settingsFile, JSON.stringify(settings));
    const now = new Date("2026-11-09T13:00:00Z");
    await publishMorningSnapshot(brief);
    const snapshots = path.join(dir, "morning-brief-snapshots");
    const [name] = await fs.readdir(snapshots);
    const snapshot = path.join(snapshots, name);
    await fs.writeFile(snapshot, "private damaged data");

    const entered = Promise.withResolvers<void>();
    const unblock = Promise.withResolvers<void>();
    let first = true;
    const readFile = fs.readFile;
    const warn = console.warn;
    let warnings = 0;
    fs.readFile = new Proxy(readFile, {
      async apply(target, receiver, args) {
        if (first && args[0] === settingsFile) {
          first = false;
          entered.resolve();
          await unblock.promise;
        }
        return Reflect.apply(target, receiver, args);
      },
    });
    console.warn = () => {
      warnings++;
    };
    const check = runScheduledMorning(now);
    try {
      await entered.promise;
      expect(runScheduledMorning(now)).toBe(check);
      expect((await readMorningSchedule(now)).automaticCheck).toEqual({
        state: "running",
        at: now.toISOString(),
      });
      unblock.resolve();
      await check;
      const failed = await readMorningSchedule(now);
      expect(failed.automaticCheck).toEqual({
        state: "failed",
        at: now.toISOString(),
      });
      expect(JSON.stringify(failed)).not.toContain("private damaged data");
      await runScheduledMorning(now);
      expect(warnings).toBe(1);
      expect(await fs.readFile(snapshot, "utf8")).toBe("private damaged data");

      await fs.writeFile(snapshot, JSON.stringify(brief));
      await runScheduledMorning(now);
      expect((await readMorningSchedule(now)).automaticCheck?.state).toBe(
        "saved",
      );
      await fs.writeFile(
        settingsFile,
        JSON.stringify({ ...settings, enabled: false }),
      );
      await runScheduledMorning(now);
      expect((await readMorningSchedule(now)).automaticCheck?.state).toBe(
        "idle",
      );
    } finally {
      fs.readFile = readFile;
      console.warn = warn;
      unblock.resolve();
      await check;
    }
  }));
