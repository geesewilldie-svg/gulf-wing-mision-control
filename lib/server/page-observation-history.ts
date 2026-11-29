import { reviewReaTarget } from "../rea-target-review";
import fs from "node:fs/promises";
import { constants, type Stats } from "node:fs";
import path from "node:path";
import type {
  PageObservationHistory,
  PageObservationRecord,
} from "../page-observation-history";

const isoTime = (value: unknown): value is string => {
  if (typeof value !== "string" || value.length !== 24) return false;
  const time = new Date(value);
  return Number.isFinite(time.getTime()) && time.toISOString() === value;
};
export function projectPageObservationRecord(
  value: any,
): PageObservationRecord | null {
  if (
    !value ||
    value.version !== 1 ||
    value.kind !== "bounded-page-source" ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
      value.runId || "",
    ) ||
    !isoTime(value.finishedAt) ||
    !Number.isInteger(value.bytes) ||
    value.bytes < 0 ||
    value.bytes > 262144 ||
    !["text/html", "text/plain"].includes(value.mediaType) ||
    !/^[a-f0-9]{64}$/.test(value.sourceSha256 || "")
  )
    return null;
  try {
    if (reviewReaTarget(value.url).url !== value.url) return null;
  } catch {
    return null;
  }
  return {
    runId: value.runId,
    url: value.url,
    finishedAt: value.finishedAt,
    bytes: value.bytes,
    mediaType: value.mediaType,
    sourceSha256: value.sourceSha256,
  };
}
const sameIdentity = (a: Stats, b: Stats) =>
  a.ino === b.ino && a.dev === b.dev && a.birthtimeMs === b.birthtimeMs;
// Fixed numbered slots only; never enumerate caller paths or return raw file text.
export async function readPageObservationHistory(
  signal: AbortSignal,
): Promise<PageObservationHistory> {
  const base: PageObservationHistory = {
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
      "Historical completed bounded-page metadata only; no source bodies are stored. Records are editable local observations, not current site health or an independent integrity proof. Reading history makes no site request.",
  };
  const root = path.resolve(
    process.env.GW_SYNC_DATA_DIR || path.join(process.cwd(), ".gulf-wing"),
  );
  const directory = path.join(root, "page-observation-receipts");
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
  const records: PageObservationRecord[] = [],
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
      const record = projectPageObservationRecord(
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
