import { authorized, response, failure } from "@/lib/server/sync-store";
import { readPageObservationHistory } from "@/lib/server/page-observation-history";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    await authorized(request, true);
    return response(await readPageObservationHistory(request.signal));
  } catch (error) {
    return failure(error);
  }
}
