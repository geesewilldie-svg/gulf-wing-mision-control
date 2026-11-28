import {
  authorized,
  sameOrigin,
  readBody,
  response,
  failure,
  SyncError,
} from "@/lib/server/sync-store";
import { reviewReaTarget } from "@/lib/rea-target-review";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    await authorized(request, true);
    const body = (await readBody(request, 4000)) as any;
    if (
      !body ||
      Array.isArray(body) ||
      Object.keys(body).length !== 2 ||
      body.action !== "review-rea-target" ||
      !Object.hasOwn(body, "url")
    )
      throw new SyncError(
        400,
        "Choose the target-review action with exactly one URL.",
      );
    request.signal.throwIfAborted();
    let result;
    try {
      result = reviewReaTarget(body.url);
    } catch (error) {
      throw new SyncError(400, (error as Error).message);
    }
    return response(result);
  } catch (error) {
    return failure(error);
  }
}
