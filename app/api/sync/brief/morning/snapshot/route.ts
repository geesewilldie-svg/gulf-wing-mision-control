import {
  authorized,
  response,
  failure,
  SyncError,
} from "@/lib/server/sync-store";
import { morningBriefSelection } from "@/lib/morning-brief-selection";
import { readMorningSnapshot } from "@/lib/server/morning-brief-snapshot";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    await authorized(request, true);
    const params = new URL(request.url).searchParams;
    if (
      params.toString().length > 400 ||
      Array.from(params.keys()).length !== 2 ||
      params.getAll("date").length !== 1 ||
      params.getAll("timezone").length !== 1
    )
      throw new SyncError(400, "Choose exactly one date and timezone.");
    let selected;
    try {
      selected = morningBriefSelection(
        params.get("date"),
        params.get("timezone"),
      );
    } catch (error) {
      throw new SyncError(400, (error as Error).message);
    }
    return response({
      brief: await readMorningSnapshot(selected.date, selected.timezone),
    });
  } catch (error) {
    return failure(error);
  }
}
