import { reviewReaTarget } from "../rea-target-review";
import fs from "node:fs/promises";
import { constants, type Stats } from "node:fs";
import path from "node:path";
import type {
  ReaOfflineHistory,
  ReaOfflineRecord,
} from "../rea-offline-inspection";

const isoTime = (value: unknown): value is string => {
  if (typeof value !== "string" || value.length !== 24) return false;
  const time = new Date(value);
  return Number.isFinite(time.getTime()) && time.toISOString() === value;
};
export function projectReaOfflineRecord(value: any): ReaOfflineRecord | null {
  if (
    !value ||
    value.version !== 1 ||
    value.kind !== "offline-source-snapshot" ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
      value.runId || "",
    ) ||
    !isoTime(value.completedAt) ||
    !isoTime(value.sourceCheckedAt) ||
    value.sourceCheckedAt > value.completedAt ||
    value.finishedAt !== value.completedAt ||
    value.executionReady !== false ||
    typeof value.truncated !== "boolean" ||
    !Number.isInteger(value.fragmentBytes) ||
    value.fragmentBytes < 0 ||
    value.fragmentBytes > 131072 ||
    !/^ev_[a-f0-9]{64}$/.test(value.evidenceId || "") ||
    typeof value.completeness !== "string" ||
    !/^[a-z_-]{1,80}$/.test(value.completeness)
  )
    return null;
  for (const field of ["sourceSha256", "fragmentSha256", "evidenceSha256"])
    if (!/^[a-f0-9]{64}$/.test(value[field] || "")) return null;
  try {
    if (reviewReaTarget(value.url).url !== value.url) return null;
  } catch {
    return null;
  }
  return {
    version: 1,
    runId: value.runId,
    url: value.url,
    finishedAt: value.finishedAt,
    completedAt: value.completedAt,
    sourceCheckedAt: value.sourceCheckedAt,
    sourceSha256: value.sourceSha256,
    fragmentSha256: value.fragmentSha256,
    evidenceId: value.evidenceId,
    evidenceSha256: value.evidenceSha256,
    fragmentBytes: value.fragmentBytes,
    truncated: value.truncated,
    completeness: value.completeness,
    executionReady: false,
    receiptState: "saved",
    notice:
      "Historical offline sanitized-source inspection metadata. Not a fresh website check, signed proof or live rendered-site inspection. No source body or raw artifact is retained in this record.",
  };
}
const sameIdentity = (a: Stats, b: Stats) =>
  a.ino === b.ino && a.dev === b.dev && a.birthtimeMs === b.birthtimeMs;
// Fixed numbered slots only; never enumerate caller paths or return raw file text.
export async function readReaOfflineHistory(
  signal: AbortSignal,
): Promise<ReaOfflineHistory> {
  const base: ReaOfflineHistory = {
    state: "unavailable",
    readAt: new Date().toISOString(),
    records: [],
    validRecords: 0,
    withheldRecords: 0,
    occupiedSlots: 0,
    capacity: 100,
    pageLimit: 20,
    generalSiteInspectionReady: false,
    notice:
      "Historical offline REA metadata only; no source bodies or raw artifacts are stored. Reading history starts no site, tool, browser or model request. Records are editable, not independent evidence of current readiness.",
  };
  const root = path.resolve(
    process.env.GW_SYNC_DATA_DIR || path.join(process.cwd(), ".gulf-wing"),
  );
  const directory = path.join(root, "rea-offline-receipts");
  const identities: { name: string; stat: Stats }[] = [];
  try {
    for (const name of [root, directory]) {
      signal.throwIfAborted();
      const stat = await fs.lstat(/* turbopackIgnore: true */ name);
      if (!stat.isDirectory() || stat.isSymbolicLink()) return base;
      identities.push({ name, stat });
    }
  } catch (error) {
    signal.throwIfAborted();
    return {
      ...base,
      state:
        (error as NodeJS.ErrnoException).code === "ENOENT"
          ? "not-created"
          : "unavailable",
    };
  }
  const records: ReaOfflineRecord[] = [],
    seen = new Set<string>();
  let occupiedSlots = 0,
    withheldRecords = 0;
  for (let slot = 0; slot < 100; slot++) {
    signal.throwIfAborted();
    let handle;
    let exists = false;
    try {
      const name = path.join(directory, slot + ".json");
      const before = await fs.lstat(/* turbopackIgnore: true */ name);
      exists = true;
      if (!before.isFile() || before.isSymbolicLink() || before.size > 8000)
        throw Error();
      handle = await fs.open(
        /* turbopackIgnore: true */ name,
        constants.O_RDONLY | (constants.O_NOFOLLOW || 0),
      );
      const opened = await handle.stat();
      if (
        !opened.isFile() ||
        !sameIdentity(before, opened) ||
        opened.size !== before.size
      )
        throw Error();
      const buffer = Buffer.alloc(8001),
        read = await handle.read(buffer, 0, buffer.length, 0);
      const after = await handle.stat(),
        current = await fs.lstat(/* turbopackIgnore: true */ name);
      if (
        read.bytesRead !== before.size ||
        read.bytesRead > 8000 ||
        !sameIdentity(before, after) ||
        !sameIdentity(before, current) ||
        current.isSymbolicLink() ||
        after.mtimeMs !== before.mtimeMs ||
        current.mtimeMs !== before.mtimeMs ||
        current.size !== before.size ||
        after.size !== before.size
      )
        throw Error();
      const record = projectReaOfflineRecord(
        JSON.parse(buffer.subarray(0, read.bytesRead).toString("utf8")),
      );
      if (!record || seen.has(record.runId)) throw Error();
      seen.add(record.runId);
      records.push(record);
    } catch (error) {
      if (exists || (error as NodeJS.ErrnoException).code !== "ENOENT") {
        withheldRecords++;
        exists = true;
      }
    } finally {
      if (exists) occupiedSlots++;
      await handle?.close().catch(() => {});
    }
  }
  signal.throwIfAborted();
  for (const identity of identities) {
    try {
      const after = await fs.lstat(/* turbopackIgnore: true */ identity.name);
      if (
        !after.isDirectory() ||
        after.isSymbolicLink() ||
        !sameIdentity(identity.stat, after)
      )
        return base;
    } catch {
      return base;
    }
  }
  records.sort(
    (a, b) =>
      b.finishedAt.localeCompare(a.finishedAt) ||
      a.runId.localeCompare(b.runId),
  );
  return {
    ...base,
    state: "available",
    records: records.slice(0, 20),
    validRecords: records.length,
    withheldRecords,
    occupiedSlots,
  };
}
