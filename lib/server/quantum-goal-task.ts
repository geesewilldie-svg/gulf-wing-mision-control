import { createHash } from "node:crypto";
import { withOperations } from "./agent-operations";
import { currentPlanningPolicy, createTask, finishTask } from "./foundation/store";
import { scope, type NexusTask } from "../foundation/contracts";
import { SyncError } from "./sync-store";
import { adaptiveGoalContext, formatAdaptiveArtifact } from "../operations/quantum-goal.mjs";
import { id, OpsError } from "../operations/csv.mjs";

// The existing tasks table stores the mode and canonical binding without a schema migration.
// The binding contains identifiers/checkpoint only, never private source record references.
const pattern=/^Quantum goal: ([A-Za-z0-9_-]{1,80}) \| Company: ([A-Za-z0-9_-]{1,80}) \| Evaluation: ([A-Za-z0-9_-]{1,80}) \| Context: ([a-f0-9]{64}) \| Owner policy: (\d{1,16}) \| Environment: (test|staging|production)$/;
const stale="Quantum decision context changed. Refresh the evaluation and create a fresh adaptive task.";
function uuidFor(value:string) {
  const h=createHash("sha256").update(value).digest("hex").slice(0,32);
  return [h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join("-");
}
export function createQuantumGoalTask(tenant:string,body:Record<string,unknown>){
  if(Object.keys(body).some(k=>!["op","tenant","runId","scope","checkpoint"].includes(k)))
    throw new SyncError(400,"Choose a saved Quantum evaluation, checkpoint and workspace only.");
  const runId=id(body.runId);
  let workspace;
  try {workspace=scope(body.scope);} catch {throw new SyncError(400,"Choose a supported workspace scope.");}
  if(typeof body.checkpoint!=="string"||!/^[a-f0-9]{64}$/.test(body.checkpoint))
    throw new SyncError(400,"Refresh the Quantum evidence checkpoint.");
  const owner=currentPlanningPolicy();
  if(!owner.planningEnabled)throw new SyncError(403,"Owner policy has paused task dispatch.");
  return withOperations(s=>s.tx(()=>{
    const view=adaptiveGoalContext(s,tenant,runId);
    if(view.checkpoint!==body.checkpoint)throw new SyncError(409,stale);
    const request="Quantum goal: "+view.objective+" | Company: "+tenant+" | Evaluation: "+runId+
      " | Context: "+view.checkpoint+" | Owner policy: "+owner.revision+" | Environment: "+view.environment;
    const taskId=createTask({mode:"quantum",scope:workspace,request,requestId:uuidFor(JSON.stringify([workspace,request]))},owner.revision);
    return {goalTaskId:taskId,scope:workspace,checkpoint:view.checkpoint};
  }));
}
// Called exclusively by the normal Foundation coordinator after claiming a task.
// Hold the Operations snapshot transaction while the existing Foundation revision
// fence commits the advisory artifact. No network, inference or business action.
export function executeQuantumGoalTask(task:NexusTask) {
  if(task.mode!=="quantum")throw new SyncError(400,"An adaptive Quantum task is required.");
  const match=pattern.exec(task.request);
  if(!match)throw new SyncError(409,"Invalid Quantum task binding. Create a fresh adaptive task.");
  const [,objective,tenant,runId,checkpoint,ownerRevision,environment]=match;
  if(Number(ownerRevision)!==task.policyRevision)throw new SyncError(409,stale);
  return withOperations(s=>s.tx(()=>{
    if(s.environment!==environment)throw new SyncError(409,stale);
    const v=adaptiveGoalContext(s,tenant,runId);
    if(v.objective!==objective||v.checkpoint!==checkpoint)throw new SyncError(409,stale);
    finishTask(task,formatAdaptiveArtifact({...v,tenant}));
  }));
}
export function quantumGoalFailure(error:unknown){
  return error instanceof SyncError||error instanceof OpsError?error.message:
    "Local Quantum planning could not finish. No external action or model request was made.";
}
