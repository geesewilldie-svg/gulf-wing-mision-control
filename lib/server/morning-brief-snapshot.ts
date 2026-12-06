import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { briefFile } from "./brief-store";
import { SyncError } from "./sync-store";
import { isBriefTime } from "../daily-brief";
import { morningBriefSelection } from "../morning-brief-selection";
import type { MorningBrief } from "./morning-brief";
const directory = () =>
  path.join(path.dirname(briefFile()), "morning-brief-snapshots");
function filename(date: string, timezone: string) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    typeof timezone !== "string" ||
    timezone.length > 100
  )
    throw Error("Unsupported brief identity");
  return path.join(
    directory(),
    createHash("sha256")
      .update(JSON.stringify([date, timezone]))
      .digest("hex") + ".json",
  );
}
function project(value: any, date: string, timezone: string): MorningBrief {
  morningBriefSelection(value?.date, value?.timezone);
  if (
    value?.version !== 1 ||
    value.date !== date ||
    value.timezone !== timezone ||
    typeof value.generatedAt !== "string" ||
    value.generatedAt.length > 40 ||
    !Number.isFinite(Date.parse(value.generatedAt)) ||
    (value.targetTime !== undefined && !isBriefTime(value.targetTime)) ||
    typeof value.late !== "boolean" ||
    typeof value.text !== "string" ||
    value.text.length > 250000 ||
    !Array.isArray(value.sources) ||
    value.sources.length > 100 ||
    value.sources.some((s: unknown) => typeof s !== "string" || s.length > 500)
  )
    throw Error("Unsupported saved brief");
  return {
    version: 1,
    date,
    timezone,
    generatedAt: value.generatedAt,
    ...(value.targetTime !== undefined && { targetTime: value.targetTime }),
    late: value.late,
    text: value.text,
    sources: value.sources,
  };
}
export async function readMorningSnapshot(
  date: string,
  timezone: string,
): Promise<MorningBrief | null> {
  return readSavedMorningFile(filename(date, timezone), directory(), {
    date,
    timezone,
  });
}
export async function readSavedMorningFile(
  file: string,
  parent: string,
  identity?: { date: string; timezone: string },
): Promise<MorningBrief | null> {
  try {
    return await readMorningRecord(file, parent, 300000, (value) =>
      project(
        value,
        identity?.date ?? value?.date,
        identity?.timezone ?? value?.timezone,
      ),
    );
  } catch {
    throw new SyncError(
      503,
      "The saved morning brief cannot be read. Existing data was preserved.",
    );
  }
}

export async function readMorningRecord<T>(
  file: string,
  parent: string,
  limit: number,
  validate: (value: any) => T,
): Promise<T | null> {
  let handle;
  try {
    const dir = await fs.lstat(/* turbopackIgnore: true */ parent);
    if (!dir.isDirectory() || dir.isSymbolicLink()) throw Error();
    const before = await fs.lstat(/* turbopackIgnore: true */ file);
    if (!before.isFile() || before.isSymbolicLink() || before.size > limit)
      throw Error();
    handle = await fs.open(/* turbopackIgnore: true */ file, "r");
    const opened = await handle.stat();
    if (
      opened.ino !== before.ino ||
      opened.dev !== before.dev ||
      opened.size !== before.size
    )
      throw Error();
    const buffer = Buffer.alloc(before.size + 1),
      read = await handle.read(buffer, 0, buffer.length, 0),
      after = await handle.stat(),
      current = await fs.lstat(/* turbopackIgnore: true */ file);
    if (
      read.bytesRead !== before.size ||
      after.size !== before.size ||
      after.mtimeMs !== before.mtimeMs ||
      current.ino !== before.ino ||
      current.dev !== before.dev ||
      current.isSymbolicLink() ||
      current.size !== before.size ||
      current.mtimeMs !== before.mtimeMs
    )
      throw Error();
    return validate(
      JSON.parse(buffer.subarray(0, read.bytesRead).toString("utf8")),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  } finally {
    await handle?.close().catch(() => {});
  }
}
export type MorningSnapshotEntry = Pick<MorningBrief, "date" | "timezone" | "generatedAt" | "late" | "targetTime">;
export async function listMorningSnapshots(timezone: string) {
  morningBriefSelection("2000-01-01", timezone);
  const parent = directory();
  let dir;
  const files: string[] = [];
  try {
    const stat = await fs.lstat(/* turbopackIgnore: true */ parent);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw Error();
    dir = await fs.opendir(/* turbopackIgnore: true */ parent);
    let inspected = 0;
    for await (const entry of dir) {
      if (++inspected > 1024) throw Error("Directory limit");
      if (/^[a-f0-9]{64}\.json$/.test(entry.name)) {
        files.push(entry.name);
        if (files.length > 128) throw Error("Snapshot limit");
      }
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT")
      throw new SyncError(503, "Saved dates cannot be listed within the directory limits. Existing snapshots were preserved; open a known date directly.");
  }
  const items: MorningSnapshotEntry[] = [];
  let unavailableRecords = 0;
  for (const name of files) {
    try {
      const value = await readSavedMorningFile(path.join(parent, name), parent);
      if (!value || path.basename(filename(value.date, value.timezone)) !== name) throw Error();
      if (value.timezone === timezone)
        items.push({ date: value.date, timezone, generatedAt: value.generatedAt, late: value.late, ...(value.targetTime !== undefined && { targetTime: value.targetTime }) });
    } catch { unavailableRecords++; }
  }
  items.sort((a, b) => b.date.localeCompare(a.date));
  return { version: 1 as const, timezone, items: items.slice(0, 50), moreSavedDates: items.length > 50, unavailableRecords };
}

export async function publishMorningSnapshot(
  value: MorningBrief,
): Promise<MorningBrief> {
  const result = project(value, value.date, value.timezone),
    file = filename(value.date, value.timezone);
  const bytes = Buffer.from(JSON.stringify(result));
  if (bytes.length > 300000)
    throw new SyncError(503, "The morning brief exceeds the snapshot limit.");
  try {
    return await publishMorningRecord(file, directory(), bytes, () =>
      readMorningSnapshot(value.date, value.timezone),
    );
  } catch (error) {
    if (error instanceof SyncError) throw error;
    throw new SyncError(
      503,
      "Morning brief publication could not be confirmed. Existing dated snapshots were preserved; no overwrite was attempted.",
    );
  }
}

export async function publishMorningRecord<T>(
  file: string,
  parent: string,
  bytes: Buffer,
  readBack: () => Promise<T | null>,
): Promise<T> {
  await fs.mkdir(/* turbopackIgnore: true */ parent, {
    recursive: true,
    mode: 0o700,
  });
  const stat = await fs.lstat(/* turbopackIgnore: true */ parent);
  if (!stat.isDirectory() || stat.isSymbolicLink())
    throw Error("Invalid morning record directory");
  const temp = path.join(
    parent,
    "pending-" + randomBytes(16).toString("hex") + ".tmp",
  );
  let handle;
  try {
    handle = await fs.open(/* turbopackIgnore: true */ temp, "wx", 0o600);
    await handle.writeFile(bytes);
    await handle.sync();
    await handle.close();
    handle = undefined;
    try {
      await fs.link(/* turbopackIgnore: true */ temp, file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    const saved = await readBack();
    if (!saved) throw Error("Morning record could not be read back");
    return saved;
  } finally {
    await handle?.close().catch(() => {});
    await fs
      .rm(/* turbopackIgnore: true */ temp, { force: true })
      .catch(() => {});
  }
}
