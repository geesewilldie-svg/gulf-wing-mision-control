import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { projectPageObservationRecord } from "./page-observation-history";
export async function retainPageObservation(
  url: string,
  finishedAt: string,
  bytes: number,
  mediaType: string,
  text: string,
) {
  const record = {
    version: 1,
    kind: "bounded-page-source",
    runId: randomUUID(),
    url,
    finishedAt,
    bytes,
    mediaType,
    sourceSha256: createHash("sha256").update(text, "utf8").digest("hex"),
  };
  const result = {
    runId: record.runId,
    sourceSha256: record.sourceSha256,
    receiptState: "pending" as "pending" | "saved",
  };
  let handle;
  try {
    if (!projectPageObservationRecord(record)) return result;
    const root = path.resolve(
      process.env.GW_SYNC_DATA_DIR || path.join(process.cwd(), ".gulf-wing"),
    );
    await fs.mkdir(root, { recursive: true, mode: 0o700 });
    const rootStat = await fs.lstat(root);
    if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) return result;
    const dir = path.join(root, "page-observation-receipts");
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    const before = await fs.lstat(dir);
    if (!before.isDirectory() || before.isSymbolicLink()) return result;
    for (let slot = 0; slot < 100; slot++) {
      try {
        handle = await fs.open(
          /* turbopackIgnore: true */ path.join(dir, slot + ".json"),
          "wx+",
          0o600,
        );
        break;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
    }
    if (!handle) return result;
    const buffer = Buffer.from(JSON.stringify(record));
    await handle.writeFile(buffer);
    await handle.sync();
    const check = Buffer.alloc(buffer.length + 1),
      read = await handle.read(check, 0, check.length, 0);
    const after = await fs.lstat(dir),
      rootAfter = await fs.lstat(root);
    if (
      read.bytesRead === buffer.length &&
      check.subarray(0, read.bytesRead).equals(buffer) &&
      !after.isSymbolicLink() &&
      after.ino === before.ino &&
      after.dev === before.dev &&
      !rootAfter.isSymbolicLink() &&
      rootAfter.ino === rootStat.ino &&
      rootAfter.dev === rootStat.dev
    )
      result.receiptState = "saved";
  } catch {
    /* A completed network observation must not be retried just to save metadata. */
  } finally {
    await handle?.close().catch(() => {});
  }
  return result;
}
