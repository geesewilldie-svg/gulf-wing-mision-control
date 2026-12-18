import { Operations } from "./store.mjs";
import { discoverCandidates, observeProspects } from "./client-acquisition.mjs";
import { verifyCandidates } from "./acquisition-verifier.mjs";
import { activeCampaign, monitoringCampaign, autonomousCycle } from "./acquisition-autonomy.mjs";
import { effectiveAgent, delegateSubagentForJob, queueSubagentForJob } from "./subagents.mjs";
import { neededSpecialists,specialists } from "./client-success.mjs";
import { neededComplianceSpecialists,complianceSpecialists } from "./campaign-compliance.mjs";
import { performanceAgent,performanceSpecialists } from "./performance-analyst.mjs";
import { managerAgent,managerSpecialists } from "./campaign-manager.mjs";
import { recruitmentAgent,recruitmentSpecialists } from "./recruitment.mjs";
import { contentAgent,contentSpecialists } from "./content-marketing.mjs";
import { groupResearchAgent,groupResearchSpecialists } from "./group-research.mjs";
import {
  envelope,
  sign,
  readBrowserReceipt,
  validateBrowserReceipt,
} from "./bridge.mjs";
import { readSecret } from "./vault.mjs";
export async function runOnce(store, worker = "operations-worker", options = {}) {
  const fixture = store.environment === "test" ? options.fixture : null;
  store.tick();
  const j = store.claim(worker);
  if (!j) return null;
  try {
    if (j.action !== "desktop") {
      let discovery;
      let automation;
      const check = () => {
        const latest = store.job(j.tenant,j.id);
        if (latest.state !== "running" || latest.lease !== j.lease || latest.lease_until <= Date.now())
          throw Error("Worker lease expired");
        store.assertRunning(j.tenant);
        store.assertJobPolicy(j);
      };
      const agent = effectiveAgent(store,j.tenant,j.agent);
      if(agent?.id===recruitmentAgent[0]&&j.action==="summary"){
        check();
        for(const [kind,name] of Object.entries(recruitmentSpecialists)){
          try{
            const child=delegateSubagentForJob(store,j,{taskKey:kind,name});
            const pending=store.db.prepare("SELECT 1 FROM jobs WHERE tenant=? AND agent=? AND state IN ('queued','running','approval') LIMIT 1").get(j.tenant,child.id);
            if(!pending)queueSubagentForJob(store,j,{childId:child.id,payload:{},dedupe:kind});
          }catch{/* Root remains useful if delegates are limited. */}
        }
      }
      if(agent?.id===contentAgent[0]&&j.action==="summary"){
        check();
        for(const [kind,name] of Object.entries(contentSpecialists)){
          try {
            const child=delegateSubagentForJob(store,j,{taskKey:kind,name});
            const pending=store.db.prepare("SELECT 1 FROM jobs WHERE tenant=? AND agent=? AND state IN ('queued','running','approval') LIMIT 1").get(j.tenant,child.id);
            if(!pending)queueSubagentForJob(store,j,{childId:child.id,payload:{},dedupe:kind});
          } catch { /* Root remains useful if delegated work is paused or limited. */ }
        }
      }
      if(agent?.id===groupResearchAgent[0]&&j.action==="summary"){
        check();
        for(const [kind,name] of Object.entries(groupResearchSpecialists)){
          try {
            const child=delegateSubagentForJob(store,j,{taskKey:kind,name});
            const pending=store.db.prepare("SELECT 1 FROM jobs WHERE tenant=? AND agent=? AND state IN ('queued','running','approval') LIMIT 1").get(j.tenant,child.id);
            if(!pending)queueSubagentForJob(store,j,{childId:child.id,payload:{},dedupe:kind});
          } catch { /* Root may report available evidence when delegates are limited. */ }
        }
      }
      if(agent?.id===managerAgent[0]&&j.action==="summary"){
        check();
        for(const [kind,name] of Object.entries(managerSpecialists)){
          try {
            const child=delegateSubagentForJob(store,j,{taskKey:kind,name});
            const pending=store.db.prepare("SELECT 1 FROM jobs WHERE tenant=? AND agent=? AND state IN ('queued','running','approval') LIMIT 1").get(j.tenant,child.id);
            if(!pending)queueSubagentForJob(store,j,{childId:child.id,payload:{},dedupe:kind});
          } catch { /* Keep the root useful when delegation is paused, retired, or limited. */ }
        }
      }
      if(agent?.id===performanceAgent[0]&&j.action==="summary"){
        check();
        for(const [kind,name] of Object.entries(performanceSpecialists)){
          try {
            const child=delegateSubagentForJob(store,j,{taskKey:kind,name});
            const pending=store.db.prepare("SELECT 1 FROM jobs WHERE tenant=? AND agent=? AND state IN ('queued','running','approval') LIMIT 1").get(j.tenant,child.id);
            if(!pending)queueSubagentForJob(store,j,{childId:child.id,payload:{},dedupe:kind});
          } catch { /* Root remains read-only if a specialist is paused, retired, or limited. */ }
        }
      }
      if(agent?.id==="campaign-compliance"&&j.action==="summary"){
        check();
        for(const kind of neededComplianceSpecialists(store,j.tenant)){
          try{const child=delegateSubagentForJob(store,j,{taskKey:kind,name:complianceSpecialists[kind]});
            const pending=store.db.prepare("SELECT 1 FROM jobs WHERE tenant=? AND agent=? AND state IN ('queued','running','approval') LIMIT 1").get(j.tenant,child.id);
            if(!pending)queueSubagentForJob(store,j,{childId:child.id,payload:{},dedupe:kind});
          }catch{/* Parent review remains useful even if delegation is unavailable. */}
        }
      }
      if (agent?.id === "client-success" && j.action === "summary") {
        check();
        for(const kind of neededSpecialists(store,j.tenant)) {
          try {
            const child=delegateSubagentForJob(store,j,{taskKey:kind,name:specialists[kind].name});
            const pending=store.db.prepare("SELECT 1 FROM jobs WHERE tenant=? AND agent=? AND state IN (\'queued\',\'running\',\'approval\') LIMIT 1").get(j.tenant,child.id);
            if(!pending) queueSubagentForJob(store,j,{childId:child.id,payload:{},dedupe:kind});
          } catch { /* Root still records the worklist if a delegate is paused/limited. */ }
        }
      }
      if (agent?.rootId === "client-acquisition" && j.action === "summary") {
        check();
        if (j.agent === "client-acquisition" && monitoringCampaign(store,j.tenant)) {
          automation = await autonomousCycle(store,j.tenant,{assertCurrent:check,adapter:fixture?.adapter});
          // Named helper roles are spawned only as needed from an authorized
          // parent job. A child role does not inherit live campaign sending.
          const researchDue = activeCampaign(store,j.tenant) &&
            (store.get(j.tenant,"acquisition-discovery-state","current")?.at||0) < Date.now()-86400000;
          const need = {
            "no-qualified-prospects":["research","Prospect Navigator"],
            "uncertain-hold":["reconciliation","Delivery Reconciler"],
            "inbound-recorded-review":["reply-review","Reply Review Specialist"],
          }[automation.state] || (researchDue ? ["research","Prospect Navigator"] : null);
          if (need) {
            try {
              const child = delegateSubagentForJob(store,j,{taskKey:need[0],name:need[1]});
              const queued = queueSubagentForJob(store,j,{childId:child.id,payload:{},dedupe:need[0]});
              automation = {...automation,delegate:{id:child.id,name:child.name,jobId:queued.id}};
            } catch { automation = {...automation,delegateStatus:"unavailable-or-limited"}; }
          }
        } else if (agent.taskKey === "research" && (store.environment !== "test" || fixture)) {
          const c = activeCampaign(store,j.tenant);
          if (c) {
            const p = store.tenant(j.tenant);
            const scoped = {...p,services:p.services.split(/[,;\n]+/).filter(s=>c.offers.includes(s.trim().toLowerCase())).join(";")};
            const old = store.get(j.tenant,"acquisition-discovery-state","current");
            discovery = fixture?.discover
              ? await fixture.discover(scoped)
              : await discoverCandidates(scoped,{limit:1,offset:old?.offset||0});
            check();
            const verified = fixture?.verify
              ? await fixture.verify(scoped,discovery.candidates)
              : await verifyCandidates(scoped,discovery.candidates,{limit:1,approvedAreas:c.areas});
            check();
            if (activeCampaign(store,j.tenant)?.revision !== c.revision)
              throw Error("Campaign changed during discovery");
            store.tx(()=>{
              check();
              if (verified.records.length) observeProspects(store,j.tenant,{records:verified.records},"acquisition-source-verifier");
              store.put(j.tenant,"acquisition-discovery-state","current",{at:Date.now(),offset:(old?.offset||0)+1});
            });
            discovery = {...discovery,verification:{state:verified.state,reads:verified.reads,verifiedRecords:verified.records.length}};
          }
        } else if (store.environment !== "test") {
          if (!agent.parentId) discovery = await discoverCandidates(store.tenant(j.tenant),{limit:2});
        }
      }
      store.execute(j, discovery, automation);
      return store.job(j.tenant, j.id);
    }
    const s = store.get(j.tenant, "desktop-session", j.payload.session);
    if (
      !s ||
      s.revoked ||
      s.expires < Date.now() ||
      Date.now() - s.lastActivity > 300000
    )
      throw Error("Local companion unavailable");
    const request = {
      ...envelope(j.tenant, s.id, j.payload.command),
      jobId: j.id,
      lease: j.lease,
    };
    const body = JSON.stringify(request);
    let receipt;
    try {
      const secret = readSecret(store, j.tenant, s.credentialRef);
      const r = await fetch(`http://127.0.0.1:${s.port}/command`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Nexus-Signature": sign(secret, body),
        },
        body,
        signal: AbortSignal.timeout(20000),
        redirect: "error",
      });
      if (!r.ok) throw Error("Companion rejected");
      const raw = await readBrowserReceipt(r);
      receipt = validateBrowserReceipt(
        secret,
        raw,
        r.headers.get("x-nexus-signature"),
        request,
      );
    } catch {
      store.tx(() =>
        store.finish(
          j,
          {},
          "uncertain",
          "No verified browser outcome; inspect locally before retrying.",
        ),
      );
      return store.job(j.tenant, j.id);
    }
    store.tx(() =>
      store.finish(
        j,
        { type: receipt.type, url: receipt.url, session: s.id },
        "completed",
        "Signed local browser action receipt; no registration or message delivery claimed.",
      ),
    );
    return store.job(j.tenant, j.id);
  } catch {
    store.error(j, false);
    return store.job(j.tenant, j.id);
  }
}

