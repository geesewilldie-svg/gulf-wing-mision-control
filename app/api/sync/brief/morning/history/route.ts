import { authorized, response, failure, SyncError } from "@/lib/server/sync-store";
import { morningBriefSelection } from "@/lib/morning-brief-selection";
import { listMorningSnapshots } from "@/lib/server/morning-brief-snapshot";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    await authorized(request, true);
    const params = new URL(request.url).searchParams;
    if (params.toString().length > 400 || Array.from(params.keys()).length !== 1 || params.getAll("timezone").length !== 1)
      throw new SyncError(400, "Choose exactly one timezone.");
    let timezone: string;
    try { timezone = morningBriefSelection("2000-01-01", params.get("timezone")).timezone; }
    catch { throw new SyncError(400, "Choose a valid IANA timezone."); }
    return response(await listMorningSnapshots(timezone));
  } catch (error) { return failure(error); }
}
