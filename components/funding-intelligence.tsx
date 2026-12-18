"use client";
import {useState} from "react";
export default function FundingIntelligence({data,locked,command,run,agent}:{data:any;locked:boolean;command:(p:Record<string,any>)=>Promise<any>;run:()=>void;agent:any}){
  const [selected,setSelected]=useState("business-freedom");
  const row=data.rows.find((r:any)=>r.id===selected);
  const e=row?.evidence, receipt=row?.receipt;
  const checks=[["open","Applications open"],["eligible","This entity meets all eligibility rules"],["free","No application fee"],["noMatch","No match or upfront reimbursement costs"],["noBilling","No payment method or usage-charge exposure"],["factsVerified","Applicant facts verified"]];
  return <section className="nexus-card">
    <h3>Grant · Funding Intelligence</h3>
    <p>{data.counts.leads} leads · {data.counts.draftReady} draft-ready · {data.counts.blocked} blocked · $0 authorized spend</p>
    <p>{data.discovery? "Federal source: "+data.discovery.state+" · "+new Date(data.discovery.at).toLocaleString():"Federal source not run. Allowlist api.grants.gov in Company settings for public search."}</p>
    <div className="nexus-actions">
      <button disabled={locked||!agent||agent.paused} onClick={run}>Run funding watch</button>
      <button disabled={locked||!agent} onClick={()=>void command({op:"schedule.save",agent:agent.id,minutes:1440,enabled:true,payload:{}})}>Schedule daily watch</button>
      <button disabled={locked||!agent} onClick={()=>void command({op:"schedule.save",agent:agent.id,minutes:1440,enabled:false,payload:{}})}>Disable schedule</button>
    </div>
    <p>Use Agents &amp; jobs to review scheduled jobs or enable autonomous internal summaries. No applications are sent.</p>
    {data.warnings.map((w:string)=><p key={w}>{w}</p>)}
    <label>Opportunity <select value={selected} onChange={ev=>setSelected(ev.target.value)}>
      {data.rows.map((r:any)=><option key={r.id} value={r.id}>{r.name} · {r.state}</option>)}
    </select></label>
    {row&&<article>
      <h4>{row.name}</h4><p>{row.kind} · {row.state}</p>
      {row.discovery&&<p>Federal opportunity {row.discovery.opportunityId} · {row.discovery.agency} · {row.discovery.status} · reported close {row.discovery.reportedCloseDate||"unknown"}. Verify on Grants.gov.</p>}
      {row.missing.map((x:string)=><p key={x}>Required: {x}</p>)}
      <form key={row.id+":"+(e?.revision??0)} onSubmit={ev=>{
        ev.preventDefault();const f=new FormData(ev.currentTarget);
        void command({op:"funding.evidence.record",id:row.id,name:row.name,kind:row.kind,revision:e?.revision??0,cycle:f.get("cycle"),source:f.get("source"),observedAt:new Date().toISOString(),deadline:f.get("deadline"),amount:f.get("amount"),requirements:f.get("requirements"),attested:f.get("attested")==="on",...Object.fromEntries(checks.map(([k])=>[k,f.get(k)==="on"]))});
      }}>
        <label>Program cycle / round <input name="cycle" required maxLength={100} defaultValue={e?.cycle??""}/></label>
        <label>Official source URL <input name="source" type="url" required maxLength={600} defaultValue={e?.source??""}/></label>
        <label>Verified closing date <input name="deadline" type="date" defaultValue={e?.deadline??""}/></label>
        <label>Published potential benefit <input name="amount" maxLength={150} defaultValue={e?.amount??""}/></label>
        <label>Verified requirements and application questions <textarea name="requirements" required maxLength={3000} defaultValue={e?.requirements??""}/></label>
        {checks.map(([k,label])=><label key={k}><input type="checkbox" name={k} defaultChecked={e?.[k]===true}/> {label}</label>)}
        <label><input type="checkbox" name="attested" required/> I checked the official source and this applicant's facts now.</label>
        <button disabled={locked}>Save evidence</button>
      </form>
      {row.draft&&<><h4>Application preparation packet</h4><pre className="ops-pre">{JSON.stringify(row.draft,null,2)}</pre></>}
      {e&&<form key={row.id+":"+(receipt?.revision??0)} onSubmit={ev=>{
        ev.preventDefault();const f=new FormData(ev.currentTarget);
        void command({op:"funding.receipt.record",id:row.id,cycle:e.cycle,revision:receipt?.revision??0,state:f.get("state"),reference:f.get("reference"),nextDeadline:f.get("nextDeadline"),notes:f.get("notes"),attested:f.get("attested")==="on"});
      }}>
        <h4>Record externally observed outcome</h4>
        <label>Outcome <select name="state" defaultValue={receipt?.state??"uncertain"}>{["uncertain","submitted","awarded","declined","withdrawn"].map(s=><option key={s}>{s}</option>)}</select></label>
        <label>Receipt reference <input name="reference" maxLength={400} required defaultValue={receipt?.reference??""}/></label>
        <label>Follow-up / reporting deadline <input name="nextDeadline" type="date" defaultValue={receipt?.nextDeadline??""}/></label>
        <label>Notes <textarea name="notes" maxLength={1500} defaultValue={receipt?.notes??""}/></label>
        <label><input type="checkbox" name="attested" required/> I attest to this external outcome.</label>
        <button disabled={locked}>Record outcome</button>
      </form>}
    </article>}
    <h4>Application and award history</h4>
    {data.receipts.length===0?<p>No owner-reported outcomes recorded.</p>:data.receipts.map((r:any)=><p key={r.id}>{r.programId} · {r.cycle} · owner-reported {r.state} · follow-up {r.nextDeadline||"not supplied"}</p>)}
  </section>
}
