import {
  authorized,
  sameOrigin,
  readBody,
  response,
  failure,
  SyncError,
} from "@/lib/server/sync-store";
import { withOperations } from "@/lib/server/agent-operations";
import { createQuantumGoalTask } from "@/lib/server/quantum-goal-task";
import { proposeQuantumStrategies } from "@/lib/server/quantum-reasoning";
import {
  saveSecret,
  revokeSecret,
  generatePassword,
} from "@/lib/operations/vault.mjs";
import { loadBusiness } from "@/lib/server/business-store";
import { id, OpsError } from "@/lib/operations/csv.mjs";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
function error(e: unknown) {
  return failure(
    e instanceof OpsError ? new SyncError(e.status, e.message) : e,
  );
}
export async function GET(request: Request) {
  try {
    await authorized(request, true);
    const tenant = id(
      new URL(request.url).searchParams.get("tenant") || "gulf-wing-cohosting",
    );
    return response(withOperations((s) => s.snapshot(tenant)));
  } catch (e) {
    return error(e);
  }
}
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    await authorized(request, true);
    const p = (await readBody(request, 1_100_000)) as Record<string, any>;
    if (!p || typeof p !== "object")
      throw new SyncError(400, "Choose an operations command.");
    const tenant = id(p.tenant);
    if (p.op === "quantum.goal.task")
      return response(createQuantumGoalTask(tenant,p));
    if (p.op === "quantum.propose")
      return response({proposal:await proposeQuantumStrategies(tenant,p,request.signal)});
    if (p.op === "legacy.preview") {
      if (tenant !== "gulf-wing-cohosting")
        throw new SyncError(
          403,
          "Legacy co-hosting records belong to the Gulf Wing Cohosting pilot.",
        );
      const business = await loadBusiness();
      const quote = (s: string) => '\"' + s.replaceAll('\"', '\"\"') + '\"';
      const csv = [
        "license_id,name,email,phone,address",
        ...business.records
          .filter((r) => r.kind === "Lead" && !r.isTest)
          .map((r) =>
            [r.id, r.name, r.email || "", r.phone || "", r.address || ""]
              .map(quote)
              .join(","),
          ),
      ].join("\n");
      return response({ csv, source: "Nexus co-hosting legacy leads" });
    }
    return response(
      withOperations((s) => {
        s.tenant(tenant);
        if (p.op === "credential.save") {
          return saveSecret(
            s,
            tenant,
            id(p.ref),
            p.generate === true ? generatePassword() : p.secret,
          );
        }
        if (p.op === "credential.revoke") {
          revokeSecret(s, tenant, id(p.ref));
          return { revoked: true };
        }
        if (p.op === "draft.export") {
          const c = s.get(tenant, "conversation", id(p.id));
          if (!c) throw new SyncError(404, "Draft not found.");
          const lead = s.lead(tenant, c.leadId),
            profile = s.tenant(tenant);
          if (
            c.requiresApproval ||
            c.status !== "approved-for-assisted-review" ||
            !lead.email ||
            !profile.mailbox ||
            s.suppressed(tenant, lead) ||
            lead.responded ||
            lead.score < 50 ||
            lead.owner !== c.owner
          )
            throw new SyncError(
              409,
              "Review the draft, mailbox, current owner and contact permission first.",
            );
          s.assertRunning(tenant);
          s.audit(tenant, "controller", "draft.exported", c.id);
          return {
            filename: "nexus-draft.eml",
            content: `From: ${profile.mailbox}\r\nTo: ${lead.email}\r\nSubject: Service inquiry\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nX-Unsent: 1\r\n\r\n${c.body.replace(/\r?\n/g, "\r\n")}`,
            status: "draft-exported-not-sent",
          };
        }
        return s.command(tenant, p, "controller");
      }),
    );
  } catch (e) {
    return error(e);
  }
}
