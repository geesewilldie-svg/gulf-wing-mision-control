import { askProvider, trackAgent } from "./agent-router";
import { withOperations } from "./agent-operations";
import { currentPlanningPolicy } from "./foundation/store";
import { IncompletePlanError, nexusPlanningFacts } from "./foundation/planning-quality";
import { SyncError } from "./sync-store";
import { quantumProposalContext, saveQuantumProposal } from "../operations/quantum-operations.mjs";
import { validateQuantumProposal, parseQuantumProposal } from "../operations/quantum-proposal.mjs";
import type { ModelIdentity } from "../agent-router";

const system = "You are NEXUS, a local decision-planning assistant. Generate two to four distinct actionable-but-advisory alternatives for the stated objective. Do not execute, contact anyone, claim current access, or propose tools, accounts, purchases or new spending as required. Only the operator's typed context is available. Costs, resource use and outcome probabilities are estimates, not verified facts. Use the same 0–100 scoring measure and resource unit. Give 1–3 plausible outcomes per strategy with probabilities summing to exactly 1. Return only valid JSON: {\"candidates\":[{\"key\":\"strategy-id\",\"summary\":\"under 180 characters describing the strategy and main assumption\",\"costUsd\":0,\"resources\":2,\"scenarios\":[{\"probability\":0.5,\"score\":70},{\"probability\":0.5,\"score\":90}]}]}. Use unique ASCII identifiers, finite numeric values, and no extra fields. Do not copy the example mechanically. All values are unverified pending controller review. For Nexus-specific goals, use these implemented capability facts only: " + nexusPlanningFacts;

export async function proposeQuantumStrategies(tenant:string, body:Record<string,unknown>, signal:AbortSignal) {
  const request=validateQuantumProposal(body);
  signal.throwIfAborted();
  const ownerPolicy=currentPlanningPolicy();
  if(!ownerPolicy.planningEnabled)throw new SyncError(403,"Owner policy has paused local planning.");
  const context=withOperations(s=>quantumProposalContext(s,tenant));
  let identity:ModelIdentity={requestedModel:null,reportedModel:null};
  let raw:string;
  try {
    raw=await trackAgent("quantum-intelligence",()=>askProvider("local",
      JSON.stringify(request),system,[],signal,{purpose:"planning",onIdentity:value=>{identity=value;}}),signal);
  } catch(error) {
    signal.throwIfAborted();
    if(error instanceof IncompletePlanError)throw new SyncError(422,"Local AI output was incomplete. No strategy draft was saved.");
    if(error instanceof SyncError)throw error;
    throw new SyncError(503,"Local AI is unavailable. No cloud fallback was used; manual evaluation remains available.");
  }
  signal.throwIfAborted();
  const draft=parseQuantumProposal(raw,request);
  const after=currentPlanningPolicy();
  if(!after.planningEnabled||after.revision!==ownerPolicy.revision)
    throw new SyncError(409,"Owner planning policy changed during generation. No draft was saved.");
  return withOperations(s=>s.tx(()=>{
    signal.throwIfAborted();
    return saveQuantumProposal(s,tenant,context,request,draft,identity,"controller");
  }));
}
