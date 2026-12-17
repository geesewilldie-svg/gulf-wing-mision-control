import { authorized, failure, response } from "@/lib/server/sync-store";
import { withOperations } from "@/lib/server/agent-operations";
import { portfolioAgentGraph } from "@/lib/operations/agent-graph.mjs";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    // Paired displays may read the presentation-only graph, never CRM data,
    // job payloads, secrets or operational mutations.
    await authorized(request);
    return response(withOperations(store => portfolioAgentGraph(store)));
  } catch (e) { return failure(e); }
}
