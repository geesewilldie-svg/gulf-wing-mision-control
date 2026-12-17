"use client";
import { useState } from "react";
type Draft={id:string;revision:number;kind:string;target:string|null;group:string;leadId:string|null;channel:string|null;intent:string;account:string;body:string;planned:string;state:string;flags:{category:string;code:string;message:string}[];claimsConfirmed:boolean;claimsRef:string;archived:boolean;reviewed:any};
type View={drafts:Draft[];rules:any[];history:any[];counts:{total:number;held:number;ready:number;archived:number};budget:number};
type Command=(p:Record<string,any>)=>Promise<any>;
const groups=["service","recruitment","community"];
export default function CampaignCompliance({data,leads,locked,command,run,agent}:{data:View;leads:any[];locked:boolean;command:Command;run:()=>void;agent:any}){
  const [csv,setCSV]=useState(""),[source,setSource]=useState(""),[account,setAccount]=useState(""),[observed,setObserved]=useState(""),[selected,setSelected]=useState(""),[filter,setFilter]=useState("held"),[query,setQuery]=useState(""),[error,setError]=useState("");
  const d=data.drafts.find(x=>x.id===selected),rule=d?.kind==="group"?data.rules.find(x=>x.target===d.target):null;
  const visible=data.drafts.filter(x=>(filter==="all"||x.state===filter)&&[x.group,x.target,x.intent,x.account,x.body].join(" ").toLowerCase().includes(query.toLowerCase()));
  async function doImport(e:React.FormEvent){e.preventDefault();setError("");try{
    const v=await command({op:"compliance.tracker.import",csv,source,account,observedAt:new Date(observed).toISOString()});if(v)setCSV("");
  }catch{setError("Enter the tracker observation date and time.");}}
  return <>
    <section className="nexus-card"><h3>Campaign Compliance</h3><p>Check group permissions, history, duplicate content and contact authorization. A cleared draft is only ready for human review; no posting or sending is enabled.</p>
      <dl className="ops-metrics">{[["Drafts",data.counts.total],["Held",data.counts.held],["Ready for review",data.counts.ready],["Archived",data.counts.archived],["Software cost","$0"]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <p>Agent: {agent?.mode||"Not registered"}{agent?.paused?" (paused)":""}. Schedule periodic internal checks from Agents &amp; jobs.</p><div className="nexus-actions"><button disabled={locked||!agent||agent.paused} onClick={run}>Queue compliance review</button></div>
    </section>
    <section className="nexus-card"><h3>Import a Gulf Wing campaign tracker</h3><p>Use the existing December 15–17 tracker format. Imported outcomes remain historical; membership and rules require fresh evidence.</p>
      <form onSubmit={doImport}>
        <label>Tracker file<input type="file" accept=".csv,text/csv" onChange={async e=>{const f=e.target.files?.[0];if(f){if(f.size>200000){setError("Use a CSV smaller than 200 KB.");return;}setCSV(await f.text());setError("");}}}/></label>
        <label>CSV content<textarea value={csv} onChange={e=>setCSV(e.target.value)} required maxLength={200000} rows={4}/></label>
        <label>Stable source name<input required value={source} onChange={e=>setSource(e.target.value)} maxLength={180} placeholder="Gulf-Wing-Dec15-17-Campaign-Tracker.csv"/></label>
        <label>Actual posting account or Page<input required value={account} onChange={e=>setAccount(e.target.value)} maxLength={160}/></label>
        <label>Tracker observation date and time<input required type="datetime-local" value={observed} onChange={e=>setObserved(e.target.value)}/></label>
        {error&&<p role="alert">{error}</p>}<div className="nexus-actions"><button disabled={locked}>Import historical records</button></div>
      </form>
    </section>
    <section className="nexus-card"><h3>New review draft</h3><DraftForm key="new" locked={locked} command={command} leads={leads}/></section>
    <section className="nexus-card" aria-label="Campaign compliance queue"><h3>Compliance review queue</h3>
      <label>Search drafts<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Group, campaign or account"/></label>
      <label>Review status<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="held">Held</option><option value="ready-for-human-review">Ready for human review</option><option value="archived">Archived</option><option value="all">All</option></select></label>
      {!visible.length&&<p>No drafts match these filters.</p>}
      {visible.slice(0,100).map(x=><article key={x.id}><h4>{x.group||x.channel||"Campaign draft"} · {x.intent}</h4><p>{x.state} {x.planned?"· "+x.planned:""}</p><p>{x.flags.map(y=>y.message).join(" ")||"No current automated flags; manual review still required."}</p>
        {x.reviewed&&<small>{Object.values(x.reviewed.specialists||{}).map((v:any)=>v.name).join(", ")||"Parent reviewed"}</small>}
        <div className="nexus-actions"><button type="button" aria-pressed={selected===x.id} onClick={()=>setSelected(x.id)}>Inspect review</button></div></article>)}
      {visible.length>100&&<p>Showing first 100 matches. Narrow the search to view others.</p>}
    </section>
    {d&&<section className="nexus-card" aria-label="Selected compliance review"><h3>{d.group||d.channel||"Selected draft"}</h3><p>{d.target||"Company CRM contact"}</p><DraftForm key={d.id+":"+d.revision} data={d} locked={locked} command={command} leads={leads}/>
      {d.kind==="group"&&<><h4>Account-specific group evidence</h4><RuleForm key={d.id+":"+(rule?.revision||0)} draft={d} rule={rule} locked={locked} command={command}/><h4>Recorded group outcomes</h4><HistoryForm key={d.id} draft={d} locked={locked} command={command}/>{data.history.filter(h=>h.target===d.target).map(h=><p key={h.id}>{h.status} · {new Date(h.observedAt).toLocaleString()} · {h.source}</p>)}</>}
      <div className="nexus-actions"><button onClick={()=>setSelected("")}>Close review</button></div>
    </section>}
  </>;
}
function DraftForm({data,leads,locked,command}:{data?:Draft;leads:any[];locked:boolean;command:Command}){
  const [kind,setKind]=useState(data?.kind||"group"),[group,setGroup]=useState(data?.group||""),[target,setTarget]=useState(data?.target||""),[leadId,setLeadId]=useState(data?.leadId||leads[0]?.id||""),[channel,setChannel]=useState(data?.channel||"business-email"),[intent,setIntent]=useState(data?.intent||"service"),[account,setAccount]=useState(data?.account||""),[body,setBody]=useState(data?.body||""),[claims,setClaims]=useState(data?.claimsConfirmed||false),[reference,setReference]=useState(data?.claimsRef||""),[archived,setArchived]=useState(data?.archived||false);
  return <form onSubmit={async e=>{e.preventDefault();const v=await command({op:"compliance.draft.save",id:data?.id||crypto.randomUUID(),revision:data?.revision||0,kind,group,target,leadId,channel,intent,account,body,claimsConfirmed:claims,claimsRef:reference,planned:data?.planned||"",archived});if(v&&!data){setBody("");setClaims(false);setReference("");}}}>
    <label>Destination type<select value={kind} disabled={!!data} onChange={e=>setKind(e.target.value)}><option value="group">Facebook group</option><option value="contact">Known CRM contact</option></select></label>
    {kind==="group"?<><label>Group name<input value={group} onChange={e=>setGroup(e.target.value)} required maxLength={180}/></label><label>Exact group URL<input type="url" value={target} onChange={e=>setTarget(e.target.value)} required disabled={!!data}/></label></>:<><label>Contact<select value={leadId} disabled={!!data} onChange={e=>setLeadId(e.target.value)} required>{leads.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label><label>Channel<select value={channel} onChange={e=>setChannel(e.target.value)}><option value="business-email">Business email</option><option value="facebook-messenger">Messenger (assisted only)</option></select></label></>}
    <label>Campaign category<select value={intent} onChange={e=>setIntent(e.target.value)}>{groups.map(k=><option key={k}>{k}</option>)}</select></label>
    <label>Posting account or mailbox<input value={account} onChange={e=>setAccount(e.target.value)} required disabled={!!data} maxLength={160}/></label>
    <label>Draft content<textarea value={body} onChange={e=>{setBody(e.target.value);setClaims(false);}} required rows={5} maxLength={10000}/></label>
    <label className="business-check"><input type="checkbox" checked={claims} onChange={e=>setClaims(e.target.checked)}/>I verified these exact claims and wording against approved business facts.</label>
    {claims&&<label>Evidence reference<input value={reference} onChange={e=>setReference(e.target.value)} required maxLength={500}/></label>}
    {data&&<label className="business-check"><input type="checkbox" checked={archived} onChange={e=>setArchived(e.target.checked)}/>Archive this draft (historical outcomes remain)</label>}
    <div className="nexus-actions"><button disabled={locked}>Save review draft</button></div>
  </form>;
}
function RuleForm({draft,rule,locked,command}:{draft:Draft;rule:any;locked:boolean;command:Command}){
  const [membership,setMembership]=useState(rule?.membership||"unknown"),[permission,setPermission]=useState(rule?.permission||"unknown"),[intents,setIntents]=useState<string[]>(rule?.intents||[]),[hours,setHours]=useState(rule?.minimumHours||24),[days,setDays]=useState<string>((rule?.days||[]).join(",")),[observed,setObserved]=useState(""),[evidence,setEvidence]=useState(rule?.evidence||""),[history,setHistory]=useState(false),[checked,setChecked]=useState(false);
  return <form onSubmit={async e=>{e.preventDefault();const time=new Date(observed).toISOString();await command({op:"compliance.rule.save",target:draft.target,group:draft.group,account:draft.account,membership,permission,intents,minimumHours:Number(hours),days:days.trim()?days.split(",").map(Number):[],observedAt:time,historyCheckedAt:history?time:null,historyConfirmed:history,evidence,revision:rule?.revision||0,verified:checked});}}>
    <label>Membership and participation<select value={membership} onChange={e=>setMembership(e.target.value)}>{["unknown","confirmed","pending","not-member"].map(x=><option key={x}>{x}</option>)}</select></label>
    <label>Promotion permission<select value={permission} onChange={e=>setPermission(e.target.value)}>{["unknown","allowed","prohibited","approval-required"].map(x=><option key={x}>{x}</option>)}</select></label>
    {groups.map(k=><label key={k} className="business-check"><input type="checkbox" checked={intents.includes(k)} onChange={e=>setIntents(old=>e.target.checked?[...old,k]:old.filter(v=>v!==k))}/>Group explicitly permits {k}</label>)}
    <label>Minimum post interval (hours)<input type="number" min={1} max={2160} value={hours} onChange={e=>setHours(Number(e.target.value))} required/></label>
    <label>Allowed weekdays, if restricted (0=Sunday through 6=Saturday)<input value={days} onChange={e=>setDays(e.target.value)} placeholder="e.g. 1,3,5"/></label>
    <label>Actual observation date and time<input required type="datetime-local" value={observed} onChange={e=>setObserved(e.target.value)}/></label>
    <label>Evidence or admin rule reference<textarea value={evidence} onChange={e=>setEvidence(e.target.value)} required maxLength={600}/></label>
    <label className="business-check"><input type="checkbox" checked={history} onChange={e=>setHistory(e.target.checked)}/>I inspected this Page's pending and published activity at the observation time.</label>
    <label className="business-check"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)} required/>I confirm the evidence above.</label>
    <div className="nexus-actions"><button disabled={locked}>Save group evidence</button></div>
  </form>;
}
function HistoryForm({draft,locked,command}:{draft:Draft;locked:boolean;command:Command}){
  const [status,setStatus]=useState("uncertain"),[url,setURL]=useState(""),[ref,setRef]=useState(""),[observed,setObserved]=useState(""),[verified,setVerified]=useState(false);
  return <form onSubmit={async e=>{e.preventDefault();const v=await command({op:"compliance.history.record",target:draft.target,account:draft.account,status,postUrl:url||undefined,reference:ref,observedAt:new Date(observed).toISOString(),source:"Controller-recorded outcome",draftId:draft.id,body:draft.body,verified});if(v){setURL("");setRef("");setObserved("");setVerified(false);}}}>
    <label>Observed outcome<select value={status} onChange={e=>setStatus(e.target.value)}>{["uncertain","pending","published","removed","declined"].map(x=><option key={x}>{x}</option>)}</select></label>
    <label>Exact matching post permalink<input type="url" value={url} onChange={e=>setURL(e.target.value)} required={["pending","published"].includes(status)}/></label>
    {!url&&<label>Evidence reference<input value={ref} onChange={e=>setRef(e.target.value)} required maxLength={180}/></label>}
    <label>Observed time<input type="datetime-local" required value={observed} onChange={e=>setObserved(e.target.value)}/></label>
    <label className="business-check"><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)} required/>I confirm the observed outcome; this does not submit a post.</label>
    <div className="nexus-actions"><button disabled={locked}>Record outcome</button></div>
  </form>;
}
