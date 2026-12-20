import { agentPolicyView } from "./subagents.mjs";
import { quantumCoordinator, quantumReviewRoles } from "./quantum-coordination.mjs";
import { quantumGraphNodes } from "./quantum-operations.mjs";
import { managerAgent,managerPeers } from "./campaign-manager.mjs";
import { complianceSpecialists } from "./campaign-compliance.mjs";
import { performanceSpecialists } from "./performance-analyst.mjs";
import { managerSpecialists } from "./campaign-manager.mjs";
import { contentSpecialists } from "./content-marketing.mjs";
import { groupResearchSpecialists } from "./group-research.mjs";
import { specialists as successSpecialists } from "./client-success.mjs";
import { contentAgent } from "./content-marketing.mjs";
import { groupResearchAgent } from "./group-research.mjs";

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
// Compiled specialist roles are visible as available before instantiation.
// They are not runtime workers and do not create records, jobs or authority.
const builtSpecialists=Object.freeze({
  "client-acquisition":{research:"Prospect Navigator",reconciliation:"Delivery Reconciler","reply-review":"Reply Review Specialist"},
  "client-success":Object.fromEntries(Object.entries(successSpecialists).map(([k,v])=>[k,v.name])),
  "campaign-compliance":complianceSpecialists,"performance-analyst":performanceSpecialists,
  "campaign-manager":managerSpecialists,"group-research":groupResearchSpecialists,"content-marketing":contentSpecialists,
  [quantumCoordinator[0]]:quantumReviewRoles
});
export const CORE_ID = "core";
export function portfolioAgentGraph(store, at = Date.now()) {
  const nodes = [{id:CORE_ID,label:"NEXUS Core",group:"core",status:"registered",depth:0}];
  const quantum = quantumGraphNodes(store.globalStop());
  nodes.push(...quantum.nodes);
  const edges = [...quantum.edges];
  for (const [id,label,detail] of legacy) {
    nodes.push({id:"role:"+id,label,detail,group:"legacy",status:"illustrative",depth:1});
    edges.push({source:CORE_ID,target:"role:"+id,type:"role"});
  }
  const managerRegistered=store.tenants().some(c=>store.get(c.id,"agent",managerAgent[0]));
  for (const [id,label] of facebook) {
    // Registered workers supersede their originally planned Facebook roles.
    if(id==="manager"&&managerRegistered)continue;
    if(id==="content"&&store.tenants().some(c=>store.get(c.id,"agent",contentAgent[0])))continue;
    if(id==="research"&&store.tenants().some(c=>store.get(c.id,"agent",groupResearchAgent[0])))continue;
    if(id==="compliance"&&store.tenants().some(c=>store.get(c.id,"agent","campaign-compliance")))continue;
    if(id==="analytics"&&store.tenants().some(c=>store.get(c.id,"agent","performance-analyst")))continue;
    nodes.push({id:"facebook:"+id,label,group:"planned",status:"planned",depth:id==="manager"?1:2,
      detail:"Earlier Facebook workflow design; live registration not verified"});
    edges.push({source:id==="manager"||managerRegistered?CORE_ID:"facebook:manager",target:"facebook:"+id,type:"planned"});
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
        detail:a.division+" · "+a.capability,status,depth:a.depth+2});
      edges.push({source:a.parentId?"ops:"+company.id+":"+a.parentId:id,target:nodeId,
        type:a.parentId?"delegates":"registers"});
    }
    // A compiled specialization is shown beneath its root even before a
    // delegate is created. Actual retained delegates (including retired)
    // supersede that exact task key; never duplicate or silently reactivate.
    for(const root of agents.filter(a=>!a.parentId)){
      for(const [taskKey,name] of Object.entries(builtSpecialists[root.id]??{})){
        if(agents.some(a=>a.parentId===root.id&&a.taskKey===taskKey))continue;
        const nodeId="available:"+company.id+":"+root.id+":"+taskKey;
        const paused=root.paused||company.paused||store.globalStop();
        nodes.push({id:nodeId,label:name,group:"specialist",company:company.name,
          detail:"Built specialist · not yet instantiated; inherits parent policy when delegated",
          status:paused?"paused":"available",depth:root.depth+3});
        edges.push({source:"ops:"+company.id+":"+root.id,target:nodeId,type:"available"});
      }
    }
    if(agents.some(a=>a.id==="financial-management")){
      edges.push({source:"capability:quantum:finance",target:"ops:"+company.id+":financial-management",type:"role"});
      for(const peer of ["executive-growth","performance-analyst"])if(agents.some(a=>a.id===peer))edges.push({source:"ops:"+company.id+":financial-management",target:"ops:"+company.id+":"+peer,type:"role"});
    }
    if(agents.some(a=>a.id==="executive-growth"))edges.push({source:"capability:quantum:executive",target:"ops:"+company.id+":executive-growth",type:"role"});
    for(const peer of ["performance-analyst","campaign-manager"])if(agents.some(a=>a.id===peer))edges.push({source:"capability:quantum:business",target:"ops:"+company.id+":"+peer,type:"role"});
    if(agents.some(a=>a.id===quantumCoordinator[0]))edges.push({source:"capability:quantum",target:"ops:"+company.id+":"+quantumCoordinator[0],type:"role"});
    // Role links are informational, not parent/child permission inheritance.
    // Reuse the existing graph edge contract for older wallpaper renderers.
    if(agents.some(a=>a.id===managerAgent[0]))for(const peer of managerPeers){
      if(agents.some(a=>a.id===peer))edges.push({source:"ops:"+company.id+":"+managerAgent[0],target:"ops:"+company.id+":"+peer,type:"role"});
    }
  }
  return {version:1,environment:store.environment,generatedAt:new Date(at).toISOString(),workerOnline:online,nodes,edges};
}
