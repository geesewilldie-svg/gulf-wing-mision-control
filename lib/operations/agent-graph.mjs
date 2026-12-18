import { agentPolicyView } from "./subagents.mjs";
import { gridStatus } from "../core/distributed-intelligence.mjs";
import { privateGridStatus } from "../core/trusted-compute.mjs";

// Distinguish an existing visual role (not a verified provider) from an actual
// registered operations worker. The earlier wallpaper's planned Facebook
// workflow names remain visible as planned, never asserted as running.
const legacy = [
  ["gpt","GPT","Strategy & orchestration"],["claude","Claude","Research & analysis"],
  ["hermes","Hermes","Operations & routing"],["codex","Codex","Engineering & automation"],
  ["gemini","Gemini","Multimodal & synthesis"],["copilot","Copilot","Assistance & workflows"],
  ["obsidian","Obsidian","Knowledge & notes"],
];
const facebook = [
  ["manager","Campaign Manager"],["research","Group Research"],["content","Content Marketing"],
  ["recruitment","Recruitment"],["lead","Lead Generation"],["engagement","Client Engagement"],
  ["compliance","Compliance"],["analytics","Performance Analyst"],
];
export const CORE_ID = "core";
export function portfolioAgentGraph(store, at = Date.now()) {
  const nodes = [{id:CORE_ID,label:"NEXUS Core",group:"core",status:"registered",depth:0}];
  const edges = [];
  // One Core capability, not a company worker or a production model provider.
  // Read local evidence only: graph rendering never contacts a volunteer.
  const grid=gridStatus(store,at);
  const privateGrid=privateGridStatus(store,at);
  nodes.push({id:"core:distributed-intelligence",label:"Distributed Intelligence Manager",
    group:"agent",status:store.globalStop()?"paused":"registered",depth:1,
    detail:"Zero-additional-cost public synthetic test coordination"});
  nodes.push({id:"core:ai-horde",label:"AI Horde",group:"subagent",depth:2,
    status:grid.enabled&&grid.verifiedRecently?"registered":"paused",
    detail:grid.enabled&&grid.verifiedRecently?"Recent synthetic test passed; worker identity unverified":
      "Public synthetic only; disabled or not recently verified"});
  edges.push({source:CORE_ID,target:"core:distributed-intelligence",type:"registers"},
    {source:"core:distributed-intelligence",target:"core:ai-horde",type:"delegates"});
  nodes.push({id:"core:trusted-compute",label:"Private Compute Grid",group:"subagent",depth:2,
    status:privateGrid.enabled&&privateGrid.recent>0?"registered":"paused",
    detail:privateGrid.enabled&&privateGrid.stateAvailable
      ?privateGrid.recent+" recent owner-authorized reports � "+(privateGrid.pipelineLabEnabled?"fixed CPU pipeline lab enabled":privateGrid.syntheticJobsEnabled?"bounded synthetic dispatch enabled":"placement only")
      :"Disabled or inventory unavailable; no remote execution"});
  edges.push({source:"core:distributed-intelligence",target:"core:trusted-compute",type:"delegates"});
  for (const [id,label,detail] of legacy) {
    nodes.push({id:"role:"+id,label,detail,group:"legacy",status:"illustrative",depth:1});
    edges.push({source:CORE_ID,target:"role:"+id,type:"role"});
  }
  for (const [id,label] of facebook) {
    // Registered workers supersede their originally planned Facebook roles.
    if(id==="compliance"&&store.tenants().some(c=>store.get(c.id,"agent","campaign-compliance")))continue;
    if(id==="analytics"&&store.tenants().some(c=>store.get(c.id,"agent","performance-analyst")))continue;
    nodes.push({id:"facebook:"+id,label,group:"planned",status:"planned",depth:id==="manager"?1:2,
      detail:"Earlier Facebook workflow design; live registration not verified"});
    edges.push({source:id==="manager"?CORE_ID:"facebook:manager",target:"facebook:"+id,type:"planned"});
  }
  const workers=store.db.prepare("SELECT at FROM workers").all();
  const online=workers.some(w=>at-w.at>=0&&at-w.at<30000);
  for (const company of store.tenants()) {
    const id="company:"+company.id;
    nodes.push({id,label:company.name,group:"company",status:store.globalStop()||company.paused?"paused":"registered",depth:1});
    edges.push({source:CORE_ID,target:id,type:"company"});
    const jobs=store.db.prepare("SELECT agent,state,lease_until FROM jobs WHERE tenant=? AND state IN ('running','queued','approval')").all(company.id);
    const agents=agentPolicyView(store,company.id);
    for (const a of agents) {
      const nodeId="ops:"+company.id+":"+a.id;
      const own=jobs.filter(j=>j.agent===a.id);
      const running=online&&own.some(j=>j.state==="running"&&j.lease_until>at);
      const queued=own.some(j=>j.state==="queued"||j.state==="approval");
      const status=a.retired?"retired":a.paused||company.paused||store.globalStop()?"paused":
        running?"working":queued?"queued":"registered";
      nodes.push({id:nodeId,label:a.name,group:a.parentId?"subagent":"agent",company:company.name,
        detail:a.division+" � "+a.capability,status,depth:a.depth+2});
      edges.push({source:a.parentId?"ops:"+company.id+":"+a.parentId:id,target:nodeId,
        type:a.parentId?"delegates":"registers"});
    }
  }
  return {version:1,environment:store.environment,generatedAt:new Date(at).toISOString(),workerOnline:online,nodes,edges};
}

