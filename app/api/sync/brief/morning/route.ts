import {
  authorized,
  sameOrigin,
  response,
  failure,
} from "@/lib/server/sync-store";
import { buildMorning, readMorning } from "@/lib/server/morning-brief";
import { morningDisplayStatus } from "@/lib/server/morning-brief-dismissal";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    await authorized(request, true);
    const brief = await readMorning();
    return response({ brief, display: await morningDisplayStatus(brief) });
  } catch (e) {
    return failure(e);
  }
}
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    await authorized(request, true);
    const brief = await buildMorning();
    return response({ brief, display: await morningDisplayStatus(brief) });
  } catch (e) {
    return failure(e);
  }
}
