import {
  authorized,
  sameOrigin,
  response,
  failure,
} from "@/lib/server/sync-store";
import { loadGulfWingInbox } from "@/lib/server/gulf-wing-inbox-view";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    await authorized(request, true);
    const inbox = await loadGulfWingInbox({ signal: request.signal });
    await authorized(request, true);
    return response(inbox);
  } catch (error) {
    return failure(error);
  }
}
