import { inspectReaOfflineSource } from "@/lib/server/rea-offline-inspection";
import { observeReaTargetPage } from "@/lib/server/rea-target-page";
import { observeReaTargetHttps } from "@/lib/server/rea-target-https";
import { observeReaTargetDns } from "@/lib/server/rea-target-dns";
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
      ![
        "review-rea-target",
        "check-rea-target-dns",
        "check-rea-target-https",
        "inspect-rea-target-page",
        "inspect-rea-offline-source",
      ].includes(body.action) ||
      !Object.hasOwn(body, "url")
    )
      throw new SyncError(
        400,
        "Choose the target-review action with exactly one URL.",
      );
    request.signal.throwIfAborted();
    if (body.action === "inspect-rea-offline-source")
      return response(await inspectReaOfflineSource(body.url, request.signal));
    if (body.action === "inspect-rea-target-page")
      return response(await observeReaTargetPage(body.url, request.signal));
    if (body.action === "check-rea-target-https")
      return response(await observeReaTargetHttps(body.url, request.signal));
    if (body.action === "check-rea-target-dns")
      return response(await observeReaTargetDns(body.url, request.signal));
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
