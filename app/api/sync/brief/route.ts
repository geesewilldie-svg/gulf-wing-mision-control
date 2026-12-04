import { promises as fs } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { validBriefSettings } from "@/lib/daily-brief";
import {
  loadBriefSettings,
  briefFile,
  serializeBriefSettings,
} from "@/lib/server/brief-store";
import {
  authorized,
  sameOrigin,
  readBody,
  response,
  failure,
  SyncError,
} from "@/lib/server/sync-store";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    await authorized(request, true);
    return response(await loadBriefSettings());
  } catch (e) {
    return failure(e);
  }
}
export async function PUT(request: Request) {
  try {
    sameOrigin(request);
    await authorized(request, true);
    const body = await readBody(request);
    let incoming;
    try {
      incoming = validBriefSettings(body);
    } catch (e) {
      throw new SyncError(400, (e as Error).message);
    }
    const legacyClient = !Object.hasOwn(body as object, "morningTime");
    return await serializeBriefSettings(async () => {
      const current = await loadBriefSettings();
      if (incoming.revision !== current.revision)
        throw new SyncError(
          409,
          "Daily brief settings changed on another device. Reload records before saving again.",
        );
      const next = {
        ...incoming,
        morningTime: legacyClient ? current.morningTime : incoming.morningTime,
        revision: current.revision + 1,
      };
      const target = briefFile(),
        temp = target + "." + randomBytes(8).toString("hex") + ".tmp";
      await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
      try {
        await fs.writeFile(temp, JSON.stringify(next), {
          mode: 0o600,
          flag: "wx",
        });
        await fs.rename(temp, target);
      } finally {
        await fs.rm(temp, { force: true });
      }
      return response(next);
    });
  } catch (e) {
    return failure(e);
  }
}
