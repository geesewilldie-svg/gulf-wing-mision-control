import { withOperations } from "@/lib/server/agent-operations";
import { verify } from "@/lib/operations/bridge.mjs";
import { id, OpsError } from "@/lib/operations/csv.mjs";
import {
  readBody,
  response,
  failure,
  SyncError,
} from "@/lib/server/sync-store";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Separate scoped service credentials, never Controller cookies or workspace sync keys.
export async function POST(request: Request) {
  try {
    const company = id(request.headers.get("x-nexus-company"));
    let configured: Record<string, string> = {};
    try {
      configured = JSON.parse(process.env.NEXUS_PROSPECT_INTAKE_KEYS || "{}");
    } catch {
      throw new SyncError(503, "Intake service configuration unavailable.");
    }
    const key = Object.hasOwn(configured, company) ? configured[company] : "";
    const timestamp = request.headers.get("x-nexus-timestamp") || "";
    if (
      typeof key !== "string" ||
      key.length < 40 ||
      !/^\d{13}$/.test(timestamp) ||
      Math.abs(Date.now() - Number(timestamp)) > 300000
    )
      throw new SyncError(401, "Signed service authorization required.");
    // readBody enforces streaming byte limits; sender signs canonical JSON.stringify payload.
    const body = (await readBody(request, 16000)) as any;
    if (
      !body ||
      typeof body !== "object" ||
      !verify(
        key,
        company + "\n" + timestamp + "\n" + JSON.stringify(body),
        request.headers.get("x-nexus-signature"),
      )
    )
      throw new SyncError(401, "Signed service authorization required.");
    const result = withOperations((s) =>
      s.tx(() =>
        s.intake(company, id(body.eventId), {
          name: body.name,
          email: body.email,
          phone: body.phone ?? "",
          address: body.address ?? "",
          message: body.message,
          optIn: body.optIn === true,
        }),
      ),
    );
    return response({ accepted: true, ...result });
  } catch (e) {
    return failure(
      e instanceof OpsError ? new SyncError(e.status, e.message) : e,
    );
  }
}
