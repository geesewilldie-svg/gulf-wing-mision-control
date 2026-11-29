import { authorized, response, failure } from "@/lib/server/sync-store";
import { readReaOfflineHistory } from "@/lib/server/rea-offline-history";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    await authorized(request, true);
    return response(await readReaOfflineHistory(request.signal));
  } catch (error) {
    return failure(error);
  }
}
