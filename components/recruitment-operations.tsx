"use client";
import {useState} from "react";
type Props={data:Record<string,any>;plans:any[];locked:boolean;command:(p:Record<string,any>)=>Promise<any>;run:()=>void;agent:any};
export default function RecruitmentOperations({data,plans,locked,command,run,agent}:Props){
  const [campaign,setCampaign]=useState(""),[verified,setVerified]=useState(false);
  const relevant=plans.filter(p=>p.objective==="recruitment"&&p.status!=="draft"&&["facebook","facebook-groups","facebook-messenger"].includes(p.channel));
  const selected=relevant.find(p=>p.id===campaign);
  return <section className="nexus-card" aria-label="Recruitment inbox">
    <h3>Recruitment inbox</h3>
    <p>Messenger and group responses: assisted intake only. No live polling connection, external sending, applicant ranking or hiring decisions.</p>
    <dl className="ops-metrics">{[["Responses",data.counts.responses],["Awaiting review",data.counts.unreviewed],["Messenger",data.counts.messenger],["Group responses",data.counts.groups],["Drafts ready",data.counts.readyDrafts],["Withdrawal holds",data.counts.withdrawals]].map(([label,value])=><div key={String(label)}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <button disabled={locked||!agent||agent.paused} onClick={run}>Run recruitment review</button>
    <h4>Record an authorized inbound response</h4>
    <p>Use opaque references, not names, phone numbers, profiles, raw messages or personal details. Reuse the same applicant reference only when you have verified it is the same person.</p>
    <form onSubmit={async e=>{
      e.preventDefault();const form=e.currentTarget,d=new FormData(form);
      const result=await command({op:"recruitment.event.record",channel:d.get("channel"),accountKey:d.get("accountKey"),sourceEventId:d.get("sourceEventId"),applicantKey:d.get("applicantKey"),
        campaignId:selected?.id||null,planRevision:selected?.revision??null,role:d.get("role"),zone:d.get("zone")||null,language:d.get("language"),topic:d.get("topic"),
        receivedAt:new Date(String(d.get("receivedAt"))).toISOString(),verified});
      if(result){form.reset();setVerified(false);setCampaign("")}
    }}>
      <label>Channel<select name="channel" disabled={locked}><option value="facebook-messenger">Facebook Messenger</option><option value="facebook-group">Facebook group response</option></select></label>
      <label>Account reference<input name="accountKey" required maxLength={80} pattern="[A-Za-z0-9_-]+" disabled={locked}/></label>
      <label>Source event reference<input name="sourceEventId" required maxLength={80} pattern="[A-Za-z0-9_-]+" disabled={locked}/></label>
      <label>Applicant reference<input name="applicantKey" required maxLength={80} pattern="[A-Za-z0-9_-]+" disabled={locked}/></label>
      <label>Recruitment campaign<select value={campaign} onChange={e=>setCampaign(e.target.value)} disabled={locked}><option value="">Unlinked response</option>{relevant.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}</select></label>
      <label>Role interested in<select name="role" disabled={locked}><option value="unknown">Not specified</option><option value="crew">Cleaning crew</option><option value="supervisor">Supervisor</option></select></label>
      <label>Work zone reference<input name="zone" maxLength={80} pattern="[A-Za-z0-9_-]+" disabled={locked}/></label>
      <label>Stated language preference<select name="language" disabled={locked}><option value="unknown">Not stated</option><option value="en">English</option><option value="es">Spanish</option></select></label>
      <label>Inquiry topic<select name="topic" disabled={locked}><option value="interest">Interest</option><option value="availability">Availability</option><option value="question">Question</option><option value="withdrawal">Withdrawal / opt-out</option><option value="other">Other</option></select></label>
      <label>Received time (local)<input type="datetime-local" name="receivedAt" required disabled={locked}/></label>
      <label><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)} disabled={locked}/> I reviewed this genuine response from an authorized source.</label>
      <button disabled={locked||!verified}>Record response</button>
    </form>
    <h4>Observed inquiries</h4>
    {!data.responses.length&&<p>No authorized responses recorded.</p>}
    {data.responses.slice(0,100).map((r:any)=><article key={r.id}>
      <h4>{r.applicantKey} · {r.channel==="facebook-messenger"?"Messenger":"Group"} · {r.topic}</h4>
      <p>{new Date(r.receivedAt).toLocaleString()} · {r.role} · {r.zone||"Zone not stated"} · {r.language} · {r.status}</p>
      <p>Source: {r.accountKey} / {r.sourceEventId}</p>
      {r.draft&&<p className="ops-pre">{r.draft.body}</p>}
      <div className="nexus-actions"><button disabled={locked||r.reviewed} onClick={()=>void command({op:"recruitment.event.review",eventId:r.id,confirm:true})}>{r.reviewed?"Reviewed":"Mark reviewed"}</button>
      <button disabled={locked||r.status!=="ready-for-draft"} onClick={()=>void command({op:"recruitment.draft.prepare",eventId:r.id,confirm:true})}>Prepare private reply draft</button></div>
    </article>)}
    {data.responses.length>100&&<p>Showing newest 100 responses.</p>}
  </section>
}
