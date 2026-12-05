import {
  readMorningSnapshot,
  readSavedMorningFile,
  publishMorningSnapshot,
} from "./morning-brief-snapshot";
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import {
  addDays,
  composeBrief,
  localParts,
  type BriefSettings,
} from "../daily-brief";
import {
  loadBriefSettings,
  briefFile,
  serializeBriefSettings,
} from "./brief-store";
import { loadBusiness } from "./business-store";
import { loadOperations } from "./venture-store";
import { googleEvents } from "./google-calendar";
export type MorningBrief = {
  version: 1;
  date: string;
  timezone: string;
  generatedAt: string;
  targetTime?: string;
  late: boolean;
  text: string;
  sources: string[];
};
type MorningSchedulerCheck = {
  state: "running" | "saved" | "idle" | "failed";
  at: string;
};
export type MorningScheduleStatus = {
  date: string;
  timezone: string;
  targetTime: string;
  checkedAt: string;
  state: "paused" | "weekend" | "scheduled" | "due" | "saved" | "unavailable";
  nextDate: string | null;
  snapshot: Pick<MorningBrief, "generatedAt" | "targetTime" | "late"> | null;
  automaticCheck: MorningSchedulerCheck | null;
};

const location = () =>
  path.join(path.dirname(briefFile()), "morning-brief.json");
const shared = globalThis as typeof globalThis & {
  nexusMorningQueue?: Promise<unknown>;
  nexusMorningLiveCheck?: Promise<MorningBrief | null>;
  nexusMorningTimerCheck?: Promise<void>;
  nexusMorningTimerStatus?: MorningSchedulerCheck;
};
function isActiveWeekday(
  settings: BriefSettings,
  day: ReturnType<typeof localParts>,
) {
  return settings.enabled && day.weekday !== "Sat" && day.weekday !== "Sun";
}
export function morningDue(s: BriefSettings, now: Date) {
  const day = localParts(now, s.timezone);
  return isActiveWeekday(s, day) && day.time >= s.morningTime;
}
export async function readMorningSchedule(
  now = new Date(),
): Promise<MorningScheduleStatus> {
  const automaticCheck = shared.nexusMorningTimerStatus ?? null;
  const settings = await loadBriefSettings();
  const day = localParts(now, settings.timezone);
  let saved: MorningBrief | null = null;
  let unavailable = false;
  try {
    saved = await readMorningSnapshot(day.date, settings.timezone);
  } catch {
    unavailable = true;
  }

  let state: MorningScheduleStatus["state"];
  if (!settings.enabled) state = "paused";
  else if (!isActiveWeekday(settings, day)) state = "weekend";
  else if (saved) state = "saved";
  else if (unavailable) state = "unavailable";
  else state = day.time >= settings.morningTime ? "due" : "scheduled";

  let nextDate = null;
  if (settings.enabled) {
    nextDate = state === "scheduled" ? day.date : addDays(day.date, 1);
    const nextWeekday = new Date(nextDate + "T12:00:00Z").getUTCDay();
    if (nextWeekday === 6) nextDate = addDays(nextDate, 2);
    if (nextWeekday === 0) nextDate = addDays(nextDate, 1);
  }
  return {
    date: day.date,
    timezone: settings.timezone,
    targetTime: settings.morningTime,
    checkedAt: now.toISOString(),
    state,
    nextDate,
    automaticCheck,
    snapshot: saved && {
      generatedAt: saved.generatedAt,
      targetTime: saved.targetTime,
      late: saved.late,
    },
  };
}

function minuteOfDay(time: string) {
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

async function withCurrentSchedule(
  settings: BriefSettings,
  date: string,
  clock: () => Date,
  publish: (now: Date, localTime: string) => Promise<MorningBrief>,
) {
  return serializeBriefSettings(async () => {
    const current = await loadBriefSettings(),
      now = clock();
    const day = localParts(now, current.timezone);
    if (
      current.revision !== settings.revision ||
      current.timezone !== settings.timezone ||
      current.morningTime !== settings.morningTime ||
      day.date !== date ||
      !isActiveWeekday(current, day) ||
      day.time < current.morningTime
    )
      return null;
    return publish(now, day.time);
  });
}
async function readLegacyMorning(): Promise<MorningBrief | null> {
  const file = location();
  return readSavedMorningFile(file, path.dirname(file));
}
export async function readMorning(
  now = new Date(),
): Promise<MorningBrief | null> {
  const settings = await loadBriefSettings(),
    day = localParts(now, settings.timezone);
  return (
    (await readMorningSnapshot(day.date, settings.timezone)) ??
    (await readLegacyMorning())
  );
}

async function readMorningCalendar(settings: BriefSettings, now: Date) {
  const signal = AbortSignal.timeout(30_000);
  let onTimeout!: () => void;
  const deadline = new Promise<never>((_, reject) => {
    onTimeout = () => reject(signal.reason);
    signal.addEventListener("abort", onTimeout, { once: true });
  });
  try {
    // The deadline also covers waiting for another request to release Google's token lock.
    return await Promise.race([
      googleEvents(settings, now, fetch, signal),
      deadline,
    ]);
  } finally {
    signal.removeEventListener("abort", onTimeout);
  }
}

export function buildMorning(fixedNow?: Date): Promise<MorningBrief | null> {
  if (fixedNow === undefined && shared.nexusMorningLiveCheck)
    return shared.nexusMorningLiveCheck;
  const clock = () => fixedNow ?? new Date();
  const work = (shared.nexusMorningQueue ?? Promise.resolve())
    .catch(() => {})
    .then(async () => {
      const s = await loadBriefSettings(),
        now = clock();
      const p = localParts(now, s.timezone);
      if (!isActiveWeekday(s, p)) return null;
      const cached = await readMorningSnapshot(p.date, s.timezone);
      if (cached) return cached;
      if (p.time < s.morningTime) return null;
      const old = await readLegacyMorning();
      if (old?.date === p.date && old.timezone === s.timezone)
        return withCurrentSchedule(s, p.date, clock, () =>
          publishMorningSnapshot(old),
        );
      const candidates: {
        title: string;
        due: string;
        reason: string;
        priority?: string;
      }[] = [];
      const warnings: string[] = [];
      let calendarAvailable = false;
      let events: import("../daily-brief").CalendarItem[] = [];
      try {
        const calendar = await readMorningCalendar(s, now);
        events = calendar.events;
        warnings.push(...calendar.warnings);
        calendarAvailable = calendar.warnings.length === 0;
      } catch (error) {
        warnings.push(
          error instanceof DOMException && error.name === "TimeoutError"
            ? "Google Calendar did not finish in time. Meetings, conflicts and availability are unknown."
            : "Google Calendar unavailable or not connected. Meetings, conflicts and availability are unknown.",
        );
      }
      const sources = ["Saved real Nexus tasks"];
      try {
        if (s.industry === "Co-hosting") {
          const saved = await loadBusiness();
          const b = {
            ...saved,
            records: saved.records.filter((r) => !r.isTest),
          };
          candidates.push(
            ...b.records
              .filter((r) => r.status !== "Complete" && r.dueDate)
              .map((r) => ({
                title: r.name,
                due: r.dueDate!,
                reason: "Saved Co-hosting " + r.kind,
              })),
          );
          sources.push("Saved Co-hosting records");
        } else {
          const o = await loadOperations();
          candidates.push(
            ...o.records
              .filter(
                (r) =>
                  (s.industry === "General" || r.venture === s.industry) &&
                  !["Complete", "Archived"].includes(r.status) &&
                  r.due,
              )
              .map((r) => ({
                title: r.title,
                due: r.due,
                priority: r.status === "Blocked" ? "High" : "Normal",
                reason: "Saved " + r.venture + " record",
              })),
          );
          sources.push("Saved venture records");
        }
      } catch {
        warnings.push(
          "Business records unavailable; priorities may be incomplete.",
        );
      }
      if (calendarAvailable) sources.push("Google Calendar (read-only)");
      const b = composeBrief(s, events, now, candidates, warnings);
      // A missing integration must never produce an apparent calendar all-clear.
      const text = calendarAvailable
        ? b.text
        : b.text
            .replace(
              "No calendar items found in the selected calendars.",
              "Calendar unavailable: Google is not connected or results are incomplete.",
            )
            .replace(
              "No timed overlaps found in available selected-calendar data.",
              "Unknown: calendar connection required.",
            )
            .replace(
              "No title-matched admin intrusion found. Unclassified meetings still need review.",
              "Unknown: calendar connection required to flag interruptions.",
            )
            .replace(/: 0 calendar items/g, ": calendar unavailable");
      return withCurrentSchedule(
        s,
        p.date,
        clock,
        async (publishedAt, localTime) => {
          const result: MorningBrief = {
            version: 1,
            date: p.date,
            timezone: s.timezone,
            generatedAt: publishedAt.toISOString(),
            targetTime: s.morningTime,
            late: minuteOfDay(localTime) > minuteOfDay(s.morningTime) + 1,
            text,
            sources,
          };
          const selected = await publishMorningSnapshot(result);
          const target = location(),
            temp = target + "." + randomBytes(8).toString("hex") + ".tmp";
          await fs.mkdir(path.dirname(target), {
            recursive: true,
            mode: 0o700,
          });
          try {
            await fs.writeFile(temp, JSON.stringify(selected), {
              flag: "wx",
              mode: 0o600,
            });
            await fs.rename(temp, target);
          } finally {
            await fs.rm(temp, { force: true });
          }
          return selected;
        },
      );
    });
  shared.nexusMorningQueue = work.then(
    () => {},
    () => {},
  );
  if (fixedNow === undefined) {
    shared.nexusMorningLiveCheck = work;
    const clear = () => {
      delete shared.nexusMorningLiveCheck;
    };
    void work.then(clear, clear);
  }
  return work;
}

export function runScheduledMorning(fixedNow?: Date): Promise<void> {
  if (shared.nexusMorningTimerCheck) return shared.nexusMorningTimerCheck;

  const previous = shared.nexusMorningTimerStatus?.state;
  const timestamp = () => (fixedNow ?? new Date()).toISOString();
  shared.nexusMorningTimerStatus = { state: "running", at: timestamp() };
  const work = buildMorning(fixedNow).then(
    (brief) => {
      shared.nexusMorningTimerStatus = {
        state: brief ? "saved" : "idle",
        at: timestamp(),
      };
    },
    () => {
      shared.nexusMorningTimerStatus = { state: "failed", at: timestamp() };
      if (previous !== "failed")
        console.warn(
          "Nexus morning brief unavailable; inspect settings and private storage.",
        );
    },
  );
  shared.nexusMorningTimerCheck = work;
  void work
    .finally(() => {
      delete shared.nexusMorningTimerCheck;
    })
    .catch(() => {});
  return work;
}
