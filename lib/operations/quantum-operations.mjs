// Authenticated operations store adapter; called inside its existing transaction.
import { randomUUID } from "node:crypto";
import { OpsError, id } from "./csv.mjs";
import { evaluateQuantum, quantumLimits } from "./quantum-intelligence.mjs";
const fail = (status,message) => { throw new OpsError(status,message); };
const only = (p, allowed) => {
  if (!p || typeof p!=="object" || Array.isArray(p) || Object.keys(p).some(k=>!allowed.includes(k)))
    fail(400,"Unsupported Quantum Intelligence command fields.");
};
const policy = (store, tenant) => {
  store.assertRunning(tenant);
  const profile = store.tenant(tenant);
  if (profile.budget !== 0 || !profile.allowedActions.includes("research"))
    fail(403,"Quantum Intelligence requires the company's zero-cost research permission.");
};
export function runQuantum(store, tenant, p, actor) {
  only(p,["op","tenant","input"]);
  policy(store,tenant);
  if (store.list(tenant,"quantum-run").length >= quantumLimits.runs)
    fail(409,"Quantum Intelligence run retention limit reached; review records before continuing.");
  const result = evaluateQuantum(p.input, store.list(tenant,"quantum-feedback"));
  const run = {id:randomUUID(), at:new Date().toISOString(), ...result};
  store.put(tenant,"quantum-run",run.id,run);
  store.audit(tenant,actor,"quantum.evaluated",run.id);
  return run;
}
export function recordQuantumFeedback(store, tenant, p, actor) {
  only(p,["op","tenant","runId","strategy","actualScore","evidenceRef","operatorVerified"]);
  policy(store,tenant);
  if (p.operatorVerified !== true) fail(400,"An operator must attest to actual outcome evidence.");
  const run = store.get(tenant,"quantum-run",id(p.runId));
  if (!run) fail(404,"Quantum Intelligence run not found in this company.");
  const strategy = id(p.strategy);
  if (!run.candidates.some(c=>c.strategy===strategy&&c.eligible)) fail(400,"Choose an eligible evaluated strategy.");
  if (typeof p.actualScore!=="number" || !Number.isFinite(p.actualScore) || p.actualScore<0 || p.actualScore>100)
    fail(400,"Actual score must be between 0 and 100.");
  // An opaque identifier only; no records, URLs, contact details or secret contents.
  const evidenceRef = id(p.evidenceRef);
  const feedbackId = run.id+":"+strategy;
  const existing = store.list(tenant,"quantum-feedback");
  if (store.get(tenant,"quantum-feedback",feedbackId) || existing.some(e=>e.evidenceRef===evidenceRef))
    fail(409,"This outcome or evidence reference has already been recorded.");
  if (existing.length>=quantumLimits.feedback) fail(409,"Quantum Intelligence feedback retention limit reached.");
  const feedback = {id:feedbackId,runId:run.id,objective:run.objective,strategy,target:run.target,
    actualScore:p.actualScore,success:p.actualScore>=run.target,evidenceRef,
    provenance:"operator-attested",at:new Date().toISOString()};
  store.put(tenant,"quantum-feedback",feedbackId,feedback);
  store.audit(tenant,actor,"quantum.feedback.recorded",run.id);
  return feedback;
}
export function quantumView(store, tenant) {
  const runs = store.list(tenant,"quantum-run").sort((a,b)=>b.at.localeCompare(a.at)||b.id.localeCompare(a.id));
  const profile=store.tenant(tenant), feedback=store.list(tenant,"quantum-feedback");
  const recentRuns=runs.slice(0,5), recentIds=new Set(recentRuns.map(r=>r.id));
  // The existing controller-only snapshot returns outcome summaries for
  // the displayed runs, not the private evidence record reference.
  const recentFeedback=feedback.filter(f=>recentIds.has(f.runId)).map(f=>({
    id:f.id,runId:f.runId,strategy:f.strategy,actualScore:f.actualScore,success:f.success
  }));
  return {method:"classical-scenario-analysis", status:store.globalStop()||profile.paused?"paused":
    profile.budget===0&&profile.allowedActions.includes("research")?"available":"permission-required",
    budgetUsd:0, runCount:runs.length, feedbackCount:feedback.length,
    recentRuns,recentFeedback};
}
// A capability is not a registered background agent. Do not display synthetic
// activity; the graph reveals compiled evaluation paths, never company inputs.
export function quantumGraphNodes(paused) {
  const status=paused?"paused":"available";
  const core={id:"capability:quantum",label:"Quantum Intelligence",group:"specialist",status,depth:1,
    detail:"Local classical scenario analysis; zero spend; advisory only"};
  const pathways=[
    ["expected","Expected outcome"],["risk","Downside & uncertainty"],
    ["calibration","Outcome calibration"],["resources","Resource optimization"]
  ].map(([key,label])=>({id:"capability:quantum:"+key,label,group:"specialist",status,depth:2,
    detail:"Compiled evaluation pathway; no separate worker or quantum hardware"}));
  return {nodes:[core,...pathways],edges:[{source:"core",target:core.id,type:"available"},
    ...pathways.map(n=>({source:core.id,target:n.id,type:"available"}))]};
}
