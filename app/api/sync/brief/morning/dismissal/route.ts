import { dismissCurrentMorningBrief } from "@/lib/server/morning-brief-dismissal";
import {
  authorized,
  sameOrigin,
  readBody,
  response,
  failure,
} from "@/lib/server/sync-store";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    await authorized(request, true);
    const body = (await readBody(request, 512)) as {
      snapshotHash?: unknown;
    } | null;
    return response({
      dismissal: await dismissCurrentMorningBrief(body?.snapshotHash),
    });
  } catch (error) {
    return failure(error);
  }
}
