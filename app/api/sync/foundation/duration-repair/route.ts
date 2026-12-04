import { replaceFailedDurationSource } from "@/lib/server/foundation/task-duration-resume";
import { snapshot } from "@/lib/server/foundation/store";
import { foundationCapabilities } from "@/lib/foundation/contracts";
import {
  authorized,
  failure,
  readBody,
  response,
  sameOrigin,
  SyncError,
} from "@/lib/server/sync-store";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    await authorized(request, true);
    // A 12,000-character source can need up to six JSON bytes per code unit.
    const body = await readBody(request, 74_000);
    if (!body || typeof body !== "object" || Array.isArray(body))
      throw new SyncError(
        400,
        "Choose the failed formatter and replacement source.",
      );
    replaceFailedDurationSource(
      body as Parameters<typeof replaceFailedDurationSource>[0],
    );
    return response({ ...snapshot(), capabilities: foundationCapabilities });
  } catch (error) {
    return failure(error);
  }
}
