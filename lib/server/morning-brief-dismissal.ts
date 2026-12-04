import { createHash } from "node:crypto";
import path from "node:path";
import { localParts } from "../daily-brief";
import { briefFile, loadBriefSettings } from "./brief-store";
import type { MorningBrief } from "./morning-brief";
import {
  publishMorningRecord,
  readMorningRecord,
  readMorningSnapshot,
} from "./morning-brief-snapshot";
import { SyncError } from "./sync-store";

type DismissalReceipt = {
  version: 1;
  snapshotHash: string;
  dismissedAt: string;
};

export type MorningDisplayStatus =
  | { snapshotHash: string; available: true; dismissedAt: string | null }
  | { snapshotHash: string; available: false; dismissedAt: null };

function snapshotHash(brief: MorningBrief) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        brief.version,
        brief.date,
        brief.timezone,
        brief.generatedAt,
        brief.late,
        brief.text,
        brief.sources,
        // Keep the identity of receipts saved before snapshots recorded a target time.
        ...(brief.targetTime !== undefined ? [brief.targetTime] : []),
      ]),
    )
    .digest("hex");
}

function receiptLocation(hash: string) {
  const parent = path.join(
    path.dirname(briefFile()),
    "morning-brief-dismissals",
  );
  return { parent, file: path.join(parent, hash + ".json") };
}

function readReceipt(hash: string) {
  const { file, parent } = receiptLocation(hash);
  return readMorningRecord(file, parent, 1024, (value): DismissalReceipt => {
    if (
      value?.version !== 1 ||
      value.snapshotHash !== hash ||
      typeof value.dismissedAt !== "string" ||
      value.dismissedAt.length > 40 ||
      !Number.isFinite(Date.parse(value.dismissedAt)) ||
      new Date(value.dismissedAt).toISOString() !== value.dismissedAt
    )
      throw Error("Invalid dismissal receipt");
    return { version: 1, snapshotHash: hash, dismissedAt: value.dismissedAt };
  });
}

export async function morningDisplayStatus(
  brief: MorningBrief | null,
): Promise<MorningDisplayStatus | null> {
  if (!brief) return null;
  const hash = snapshotHash(brief);
  try {
    const saved = await readReceipt(hash);
    return {
      snapshotHash: hash,
      available: true,
      dismissedAt: saved?.dismissedAt ?? null,
    };
  } catch {
    return { snapshotHash: hash, available: false, dismissedAt: null };
  }
}

export async function dismissCurrentMorningBrief(
  hash: unknown,
  now = new Date(),
) {
  if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash))
    throw new SyncError(400, "Choose the exact morning brief to dismiss.");
  const settings = await loadBriefSettings();
  const { date } = localParts(now, settings.timezone);
  const brief = await readMorningSnapshot(date, settings.timezone);
  if (!brief || snapshotHash(brief) !== hash)
    throw new SyncError(
      409,
      "The current morning brief changed. Open it before dismissing.",
    );

  try {
    const existing = await readReceipt(hash);
    if (existing) return existing;
    const { file, parent } = receiptLocation(hash);
    const receipt = {
      version: 1,
      snapshotHash: hash,
      dismissedAt: now.toISOString(),
    };
    return await publishMorningRecord(
      file,
      parent,
      Buffer.from(JSON.stringify(receipt)),
      () => readReceipt(hash),
    );
  } catch {
    throw new SyncError(
      503,
      "Shared dismissal could not be verified. Existing data was preserved.",
    );
  }
}
