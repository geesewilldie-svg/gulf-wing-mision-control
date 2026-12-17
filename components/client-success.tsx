"use client";
import { useRef,useState } from "react";
type EventKind="onboarding-confirmed"|"service-completed"|"concern-opened"|"concern-resolved"|"renewal-due"|"client-ended";
type Task={id:string;leadId:string;client:string;type:string;state:string;dueAt:number;due:boolean;revision:number;draft:string|null;reason:string;reviewedBy:string|null;checklist?:string;source:string};
type ClientSuccessView={cases:{id:string;name:string;contactAllowed:boolean}[];tasks:Task[];events:{id:string;leadId:string;type:string;reference:string;at:number;note:string;dueAt:number|null;source:string}[];counts:{clients:number;open:number;due:number;concerns:number;completed:number};budget:number;mode:string};
const labels:Record<string,string>={welcome:"Onboarding",checkin:"Service check-in",concern:"Service recovery",renewal:"Renewal review",
  "onboarding-confirmed":"Onboarding confirmed","service-completed":"Service completed","concern-opened":"Concern reported","concern-resolved":"Concern resolved","renewal-due":"Renewal date confirmed","client-ended":"Client relationship ended"};
export default function ClientSuccess({data,locked,command,run,agent}:{data:ClientSuccessView;locked:boolean;command:(body:Record<string,any>)=>Promise<any>;run:()=>void;agent:any}){
  const [selected,setSelected]=useState(""),[type,setType]=useState<EventKind>("service-completed"),[ref,setRef]=useState(""),[note,setNote]=useState(""),[occurred,setOccurred]=useState(""),[due,setDue]=useState(""),[error,setError]=useState(""),[confirmed,setConfirmed]=useState(false);
  const retry=useRef<{key:string;id:string;occurredAt:string}|null>(null);
  const client=data.cases.find(c=>c.id===selected)?.id||data.cases[0]?.id||"";
  const date=(value:number)=>new Date(value).toLocaleString();
  async function record(e:React.FormEvent){
    e.preventDefault();setError("");
    try{
      if(!client)throw Error("Choose an operator-confirmed client.");
      if(!confirmed)throw Error("Confirm the actual evidence before recording.");
      const dueAt=type==="renewal-due"?new Date(due+"T12:00:00").toISOString():undefined;
      const key=JSON.stringify([client,type,ref,note,occurred,dueAt]);
      if(retry.current?.key!==key)retry.current={key,id:crypto.randomUUID(),occurredAt:occurred?new Date(occurred).toISOString():new Date().toISOString()};
      const {id:eventId,occurredAt}=retry.current;
      const result=await command({op:"success.event.record",leadId:client,eventId,type,reference:ref,note,occurredAt,dueAt});
      if(result){retry.current=null;setRef("");setNote("");setOccurred("");setDue("");setConfirmed(false);}
    }catch(e){setError(e instanceof Error?e.message:"Record could not be prepared.");}
  }
  const open=data.tasks.filter(t=>t.state==="open");
  const history=data.tasks.filter(t=>t.state!=="open");
  return <>
    <section className="nexus-card" aria-label="Client success dashboard">
      <h3>Client Success &amp; Retention</h3>
      <p>After a prospect is marked won, coordinate verified onboarding, service check-ins, concerns and renewal reviews. Internal work only; drafts are not sent.</p>
      <dl className="ops-metrics">{[["Clients",data.counts.clients],["Open work",data.counts.open],["Due now",data.counts.due],["Open concerns",data.counts.concerns],["Completed",data.counts.completed],["Additional software cost","$0"]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <p>Agent mode: {agent?.mode||"Not registered"}{agent?.paused?" (paused)":""}. Configure periodic internal reviews in Agents &amp; jobs.</p>
      <div className="nexus-actions"><button disabled={locked||!agent||agent.paused} onClick={run}>Queue client success review</button></div>
    </section>
    <section className="nexus-card">
      <h3>Record client lifecycle evidence</h3>
      <p>Enter actual facts from the client or an authorized operational record. No service completion, contract renewal or delivery is inferred.</p>
      {!data.cases.length?<p>Mark an accepted prospect as won in Lead radar &amp; CRM to begin its client lifecycle.</p>:<form onSubmit={record}>
        <label>Client<select value={client} onChange={e=>setSelected(e.target.value)}>{data.cases.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select></label>
        <label>Confirmed event<select value={type} onChange={e=>setType(e.target.value as EventKind)}>{(["onboarding-confirmed","service-completed","concern-opened","concern-resolved","renewal-due","client-ended"] as const).map(k=><option key={k} value={k}>{labels[k]}</option>)}</select></label>
        <label>Evidence reference<input value={ref} onChange={e=>setRef(e.target.value)} required maxLength={120} placeholder={type==="concern-resolved"?"Same reference as the reported concern":"Job, agreement or concern reference"}/></label>
        <label>Event date and time (optional; defaults to now)<input type="datetime-local" value={occurred} onChange={e=>setOccurred(e.target.value)}/></label>
        {type==="renewal-due"&&<label>Confirmed renewal date<input type="date" value={due} required onChange={e=>setDue(e.target.value)}/></label>}
        <label>Internal note<textarea value={note} onChange={e=>setNote(e.target.value)} maxLength={800}/></label>
        <label className="business-check"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} required/>I confirm this event is supported by an actual client or service record.</label>
        {error&&<p role="alert">{error}</p>}
        <div className="nexus-actions"><button disabled={locked}>Record confirmed event</button></div>
      </form>}
    </section>
    <section className="nexus-card" aria-label="Client success worklist">
      <h3>Client success worklist</h3>
      {!open.length&&<p>No open work items. Queue a review after recording actual client evidence.</p>}
      {open.map(t=><article key={t.id}>
        <h4>{labels[t.type]||t.type} — {t.client}</h4>
        <p>{t.due?"Due now":"Upcoming"} · {date(t.dueAt)} · {t.reviewedBy?"Reviewed by "+t.reviewedBy:"Specialist review pending"}</p>
        <p>{t.checklist||"Review the confirmed client evidence before taking action."}</p>
        {t.draft&&<details><summary>Review proposed message (not sent)</summary><textarea readOnly aria-label="Unsent client message" value={t.draft}/></details>}
        {!t.draft&&t.due&&<p>No outbound draft available; review internally.</p>}
        {t.due&&["checkin","renewal"].includes(t.type)?<TaskComplete key={t.id+":"+t.revision} task={t} locked={locked} command={command}/>:t.type==="welcome"?<p>Record onboarding confirmation to close this item.</p>:t.type==="concern"?<p>Record a matching concern resolution to close this item.</p>:null}
      </article>)}
      {history.length>0&&<details><summary>Task history ({history.length})</summary>{history.map(t=><p key={t.id}>{labels[t.type]} — {t.client} · {t.state}. {t.reason}</p>)}</details>}
    </section>
    <section className="nexus-card"><h3>Recorded evidence</h3>{!data.events.length?<p>No lifecycle evidence recorded.</p>:<details><summary>{data.events.length} recorded events</summary>{[...data.events].sort((a,b)=>b.at-a.at).slice(0,50).map(e=><article key={e.id}><h4>{labels[e.type]} · {e.reference}</h4><p>{date(e.at)} · Operator attestation {e.dueAt? "· Renewal "+date(e.dueAt):""}</p>{e.note&&<p>{e.note}</p>}</article>)}</details>}</section>
  </>;
}
function TaskComplete({task,locked,command}:{task:Task;locked:boolean;command:(body:Record<string,any>)=>Promise<any>}){
  const [note,setNote]=useState("");
  return <form onSubmit={async e=>{e.preventDefault();const v=await command({op:"success.task.complete",id:task.id,revision:task.revision,note});if(v)setNote("");}}>
    <label>Internal review outcome<input value={note} onChange={e=>setNote(e.target.value)} required maxLength={800} placeholder="Document the actual outcome"/></label>
    <div className="nexus-actions"><button disabled={locked}>Complete internal review</button></div>
  </form>;
}
