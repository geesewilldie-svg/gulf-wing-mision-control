import {useRef,useState,type FormEvent} from "react";

type Source={id:string;venture:string;category:string;title:string;status:string;checked:number;totalChecks:number;revision:number};
export type ExecutiveView={state:string;revision?:number;sources:Source[];sourceCount:number;limited?:boolean};
type Scenario={probability:number;revenueCents:number;expenseCents:number};
type Request={recordId:string;revision:number;horizonMonths:number;targetContributionCents:number;resourceLimit:number;riskAversion:number;candidates:{key:string;resources:number;scenarios:Scenario[]}[]};
export type ExecutiveEvidence={source:Source;horizonMonths:number;targetContributionCents:number;resourceLimit:number;scoreMeasure:string;resourceUnit:string;basis:string;
  candidates:{key:string;expectedContributionCents:number;downsideContributionCents:number;maxExpenseCents:number}[]};
type Context=ExecutiveEvidence&{checkpoint:string;preview:{candidates:{strategy:string;eligible:boolean;blockedReason:string|null;expected:number;downside:number}[]}};
type Draft={id:number;key:string;hours:string;scenarios:string};
const blank=(id:number):Draft=>({id,key:"",hours:"",scenarios:""});
const money=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n/100);
function number(v:string,min:number,max:number,name:string){
  const n=Number(v);if(!v.trim()||!Number.isFinite(n)||n<min||n>max)throw Error(name+" must be between "+min+" and "+max+".");return n;
}
function cents(v:string,max:number,name:string){
  if(!/^\d+(?:\.\d{1,2})?$/.test(v.trim()))throw Error(name+" needs a nonnegative USD amount, up to two decimal places.");
  return Math.round(number(v,0,max/100,name)*100);
}
export default function QuantumExecutive({data,locked,command,onSaved,openHolding,hasHolding}:{
  data:ExecutiveView;locked:boolean;command:(p:Record<string,unknown>)=>Promise<any>;onSaved:(id:string)=>void;openHolding:()=>void;hasHolding:boolean
}){
  const count=useRef(3);
  const [selected,setSelected]=useState("");
  const [months,setMonths]=useState("3"),[target,setTarget]=useState(""),[capacity,setCapacity]=useState(""),[risk,setRisk]=useState("0.4");
  const [drafts,setDrafts]=useState<Draft[]>(()=>[blank(1),blank(2)]);
  const [prepared,setPrepared]=useState<{request:Request;context:Context}|null>(null);
  const [reviewed,setReviewed]=useState(false),[error,setError]=useState("");
  const source=data.sources.find(r=>r.id===selected)??data.sources[0];
  const invalidate=()=>{setPrepared(null);setReviewed(false);setError("");};
  const update=(key:number,field:keyof Omit<Draft,"id">,value:string)=>setDrafts(old=>old.map(d=>d.id===key?{...d,[field]:value}:d));
  async function prepare(e:FormEvent){
    e.preventDefault();if(locked||!source)return;
    invalidate();
    try{
      const horizonMonths=number(months,1,36,"Executive planning horizon");
      if(!Number.isInteger(horizonMonths))throw Error("Use whole months.");
      const targetContributionCents=cents(target,1e12,"Contribution benchmark");
      if(!targetContributionCents)throw Error("Contribution benchmark must be positive.");
      const request:Request={recordId:source.id,revision:source.revision,horizonMonths,targetContributionCents,
        resourceLimit:number(capacity,0,1e6,"Staff-hours"),riskAversion:number(risk,0,1,"Executive risk aversion"),
        candidates:drafts.map(d=>({key:d.key.trim(),resources:number(d.hours,0,1e6,"Reserved staff-hours"),
          scenarios:d.scenarios.trim().split(/\r?\n/).map(row=>{
            const f=row.split(",");if(f.length!==3)throw Error("Each financial scenario needs probability, revenue USD, expense USD.");
            return {probability:number(f[0],0,1,"Scenario probability"),revenueCents:cents(f[1],1e12,"Revenue"),expenseCents:cents(f[2],1e8,"Expense")};
          })}))};
      const result=await command({op:"quantum.executive.preview",...request});
      if(result?.executiveContext)setPrepared({request,context:result.executiveContext});
    }catch(e){setError(e instanceof Error?e.message:"Could not prepare comparison.");}
  }
  async function save(){
    if(locked||!reviewed||!prepared)return;
    const result=await command({op:"quantum.executive.evaluate",operatorReviewed:true,executiveEvidence:{...prepared.request,checkpoint:prepared.context.checkpoint}});
    const run=result?.quantumIntelligence?.recentRuns?.find((r:any)=>r.executiveEvidence?.checkpoint===prepared.context.checkpoint);
    if(run){onSaved(run.id);invalidate();}
  }
  return <details className="quantum-executive">
    <summary>Executive growth & investment decisions</summary>
    <p>Compare expansion, revenue and resource options on a saved Holding or Future Ventures record. No launches, purchases or staffing assignments are authorized.</p>
    {data.state==="holding-only"?<>
      <p>Portfolio records stay separate from subsidiary operations. Use the isolated Holding company workspace.</p>
      <div className="nexus-actions"><button type="button" disabled={locked} onClick={openHolding}>{hasHolding?"Open Holding decision workspace":"Create isolated Holding decision workspace"}</button></div>
    </>:data.state!=="available"?<p role="status">Private venture records are unavailable. Reopen after correcting the source.</p>:!source?<p>Save an open governance, finance, opportunity, feasibility or launch-decision record in the Holding or Future Ventures desk first.</p>:<>
      <form onSubmit={prepare} onChange={invalidate}>
        <div className="quantum-grid">
          <label>Executive decision record<select value={source.id} onChange={e=>setSelected(e.target.value)} disabled={locked}>{data.sources.map(s=><option value={s.id} key={s.id}>{s.title} · {s.venture}</option>)}</select></label>
          <label>Executive planning horizon (months)<input required type="number" min="1" max="36" step="1" value={months} onChange={e=>setMonths(e.target.value)} disabled={locked}/></label>
          <label>Contribution benchmark (USD)<input required type="number" min="0.01" max="10000000000" step="0.01" value={target} onChange={e=>setTarget(e.target.value)} disabled={locked}/></label>
          <label>Available staff-hours in horizon<input required type="number" min="0" max="1000000" step="any" value={capacity} onChange={e=>setCapacity(e.target.value)} disabled={locked}/></label>
          <label>Executive downside weighting (0–1)<input required type="number" min="0" max="1" step="any" value={risk} onChange={e=>setRisk(e.target.value)} disabled={locked}/></label>
        </div>
        <p>{source.category} · {source.status} · {source.checked} of {source.totalChecks} checklist items marked reviewed. Checklist marks are not independent evidence or approvals.</p>
        {data.limited&&<p>Showing the first 100 open decision records.</p>}
        <p>Enter estimates for the entire planning horizon. Include all additional cash expense (including one-time and recurring costs). Existing staff time must fit the capacity you enter. Scores cap at the contribution benchmark; raw estimated amounts are shown separately.</p>
        {drafts.map((d,i)=><fieldset key={d.id} className="quantum-candidate"><legend>Executive option {i+1}</legend>
          <div className="quantum-grid">
            <label>Executive option {i+1} ID<input required maxLength={80} pattern="(?:[a-zA-Z0-9_]|-)+" value={d.key} onChange={e=>update(d.id,"key",e.target.value)} disabled={locked}/></label>
            <label>Reserved staff-hours<input required type="number" min="0" max="1000000" step="any" value={d.hours} onChange={e=>update(d.id,"hours",e.target.value)} disabled={locked}/></label>
          </div>
          <label>Estimated financial scenarios (probability, revenue USD, expense USD)<textarea required rows={3} maxLength={1200} value={d.scenarios} onChange={e=>update(d.id,"scenarios",e.target.value)} disabled={locked} placeholder={"0.6, 1000, 0\n0.4, 500, 0"}/></label>
          {drafts.length>2&&<div className="nexus-actions"><button type="button" disabled={locked} onClick={()=>{invalidate();setDrafts(old=>old.filter(x=>x.id!==d.id));}}>Remove executive option {i+1}</button></div>}
        </fieldset>)}
        {error&&<p role="alert">{error}</p>}
        <div className="nexus-actions">
          <button type="button" disabled={locked||drafts.length>=12} onClick={()=>{invalidate();setDrafts(old=>[...old,blank(count.current++)]);}}>Add executive option</button>
          <button type="submit" disabled={locked}>Prepare executive comparison</button>
        </div>
      </form>
      {prepared&&<article className="quantum-recommendation" aria-label="Executive comparison review">
        <h4>Review assumptions before saving</h4>
        <p>{prepared.context.source.title} · revision {prepared.context.source.revision} · {prepared.context.horizonMonths} months · {money(prepared.context.targetContributionCents)} contribution target.</p>
        <p>Estimates, not actual profit or guaranteed results. A positive expense in any entered scenario blocks that strategy under the $0 budget limit.</p>
        {prepared.context.candidates.map(c=>{const result=prepared.context.preview.candidates.find(p=>p.strategy===c.key);return <div className="quantum-result" key={c.key}>
          <h5>{c.key} · {result?.eligible?"Within entered limits":result?.blockedReason==="additional-spend-blocked"?"Blocked: additional spending":"Blocked: staff capacity"}</h5>
          <p>Expected estimated contribution: {money(c.expectedContributionCents)} · Downside: {money(c.downsideContributionCents)} · Maximum added expense: {money(c.maxExpenseCents)}.</p>
          <p>Expected normalized score: {result?.expected} / 100 · Downside score: {result?.downside} / 100.</p>
        </div>;})}
        <label className="business-check"><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)} disabled={locked}/>I reviewed the saved decision, all estimates, costs, probabilities and staff capacity. This is advisory only.</label>
        <div className="nexus-actions"><button type="button" disabled={locked||!reviewed} onClick={()=>void save()}>Save executive evaluation</button><button type="button" onClick={invalidate}>Discard comparison</button></div>
      </article>}
    </>}
  </details>;
}
