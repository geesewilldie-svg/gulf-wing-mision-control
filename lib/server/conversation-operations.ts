import { withOperations } from "./agent-operations";
export function operationsIntent(query: string) {
  return /^(?:show |what is (?:the )?)?(?:sales operations|sales agents|prospect import) status[?.!]*$/i.test(
    query.trim(),
  );
}
export function conversationOperations(workspace: string) {
  const base = {
    engine: "Nexus Agent Operations",
    sources: [],
    warnings: [],
    resetHistory: true,
    routing: {
      mode: "local",
      selected: [],
      reason: "Explicit local operations status; no model or external action.",
    },
  };
  if (workspace !== "Co-hosting")
    return {
      ...base,
      answer:
        "Select the Co-hosting workspace to inspect Gulf Wing sales operations, or open Sales & Agents for a different company. No company records were read.",
    };
  return withOperations((s) => {
    const v = s.snapshot("gulf-wing-cohosting");
    return {
      ...base,
      answer: `${v.tenant.name}: ${v.summary.leads} prospects, ${v.summary.qualified} priority prospects, ${v.jobs.filter((j: any) => j.state === "approval").length} jobs awaiting review. Worker ${v.workers.some((w: any) => w.online) ? "has a recent heartbeat" : "is offline or has no recent heartbeat"}. ${v.globalStop || v.tenant.paused ? "Operations are paused." : "Company operations are enabled subject to each agent policy."} New discretionary spend is $0. Government CSV import is available in Sales & Agents. Email delivery and account registration remain assisted; a configured endpoint or account entry is not proof of live access.`,
    };
  });
}
