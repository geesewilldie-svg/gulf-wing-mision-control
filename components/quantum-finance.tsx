import {useRef,useState,type FormEvent} from "react";
const amounts=[
 ["revenueCents","Finance reported operating revenue (USD)"],["directCostCents","Finance direct operating costs (USD)"],
 ["overheadCents","Finance other operating overhead (USD)"],["cashCents","Finance unrestricted operating cash at close (USD)"],
 ["reserveCents","Finance minimum cash reserve (USD)"],["unreservedCommitmentsCents","Finance unpaid commitments outside reserve (USD)"],
] as const;
type Amount=typeof amounts[number][0];
type Report={id:string;revision:number;start:number;end:number;basis:string;sourceRef?:string;operatingContributionCents:number;operatingMarginPercent:number|null;cashHeadroomCents:number}&Record<Amount,number>;
export type FinanceView={state:string;reports:Report[];latestId:string|null;count:number;limited:boolean;comparison:{contributionChangeCents:number}|null;basis:string;budgetUsd:number};
type Scenario={probability:number;revenueChangeCents:number;costSavingsCents:number;additionalExpenseCents:number;capitalOutlayCents:number};
type Request={recordId:string;revision:number;horizonMonths:number;targetImprovementCents:number;resourceLimit:number;riskAversion:number;candidates:{key:string;resources:number;scenarios:Scenario[]}[]};
export type FinanceEvidence={source:Report;horizonMonths:number;targetImprovementCents:number;scoreMeasure:string;resourceUnit:string;basis:string;
 candidates:{key:string;expectedImprovementCents:number;downsideImprovementCents:number;maxCashOutlayCents:number;maxCapitalOutlayCents:number}[]};
type Context=FinanceEvidence&{checkpoint:string;preview:{candidates:{strategy:string;eligible:boolean;blockedReason:string|null;expected:number;downside:number}[]}};
const money=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n/100);
export const financePeriod=(n:number)=>new Date(n).toISOString().slice(0,10);
const blankAmounts=()=>Object.fromEntries(amounts.map(([k])=>[k,""])) as Record<Amount,string>;
const blankReport=()=>({start:"",end:"",observed:"",basis:"",sourceRef:"",revision:0,values:blankAmounts()});
const blankOption=(id:number)=>({id,key:"",hours:"",scenarios:""});
function numeric(v:string,min:number,max:number,name:string){
 const n=Number(v);if(!v.trim()||!Number.isFinite(n)||n<min||n>max)throw Error(name+" is outside its permitted range.");return n;
}
function cents(v:string,max:number,name:string,signed=false){
 if(!(signed?/^-?\d+(?:\.\d{1,2})?$/:/^\d+(?:\.\d{1,2})?$/).test(v.trim()))throw Error(name+" needs a USD amount with up to two decimal places.");
 return Math.round(numeric(v,signed?-max/100:0,max/100,name)*100);
}
export default function QuantumFinance({data,locked,command,onSaved}:{
 data:FinanceView;locked:boolean;command:(p:Record<string,unknown>)=>Promise<any>;onSaved:(id:string)=>void
}){
 const latest=data.reports.find(r=>r.id===data.latestId);
 const [draft,setDraft]=useState(blankReport),[attested,setAttested]=useState(false),[reportError,setReportError]=useState("");
 const [months,setMonths]=useState("3"),[target,setTarget]=useState(""),[hours,setHours]=useState(""),[risk,setRisk]=useState("0.4");
 const optionId=useRef(3),[options,setOptions]=useState(()=>[blankOption(1),blankOption(2)]);
 const [prepared,setPrepared]=useState<{request:Request;context:Context}|null>(null),[reviewed,setReviewed]=useState(false),[error,setError]=useState("");
 const invalidate=()=>{setPrepared(null);setReviewed(false);setError("");};
 const revise=(r:Report)=>{setDraft({start:financePeriod(r.start),end:financePeriod(r.end),observed:"",basis:r.basis,sourceRef:r.sourceRef??"",revision:r.revision,
  values:Object.fromEntries(amounts.map(([k])=>[k,String(r[k]/100)])) as Record<Amount,string>});setAttested(false);setReportError("");};
 async function saveReport(e:FormEvent){
  e.preventDefault();if(locked||!attested)return;setReportError("");
  try{
   const result=await command({op:"finance.period.record",startDate:draft.start,endDate:draft.end,observedAt:new Date(draft.observed).toISOString(),
    sourceRef:draft.sourceRef.trim(),basis:draft.basis,currency:"USD",verified:true,revision:draft.revision,
    ...Object.fromEntries(amounts.map(([k,label])=>[k,cents(draft.values[k],1e12,label)]))});
   if(result){setDraft(blankReport());setAttested(false);invalidate();}
  }catch(e){setReportError(e instanceof Error?e.message:"Report was not saved.");}
 }
 async function prepare(e:FormEvent){
  e.preventDefault();if(!latest||locked)return;invalidate();
  try{
   const horizonMonths=numeric(months,1,36,"Finance horizon");if(!Number.isInteger(horizonMonths))throw Error("Use whole months.");
   const targetImprovementCents=cents(target,1e12,"Improvement benchmark");if(targetImprovementCents<=0)throw Error("Improvement benchmark must be positive.");
   const request:Request={recordId:latest.id,revision:latest.revision,horizonMonths,targetImprovementCents,
    resourceLimit:numeric(hours,0,1e6,"Available finance staff-hours"),riskAversion:numeric(risk,0,1,"Downside weighting"),
    candidates:options.map(c=>({key:c.key.trim(),resources:numeric(c.hours,0,1e6,"Reserved finance staff-hours"),
      scenarios:c.scenarios.trim().split(/\r?\n/).map(row=>{
       const f=row.split(",");if(f.length!==5)throw Error("Each scenario needs five comma-separated values.");
       return {probability:numeric(f[0],0,1,"Probability"),revenueChangeCents:cents(f[1],1e12,"Revenue change",true),costSavingsCents:cents(f[2],1e12,"Savings"),
        additionalExpenseCents:cents(f[3],1e8,"New operating expense"),capitalOutlayCents:cents(f[4],1e8,"Capital outlay")};
      })}))};
   const result=await command({op:"quantum.finance.preview",...request});
   if(result?.financeContext)setPrepared({request,context:result.financeContext});
  }catch(e){setError(e instanceof Error?e.message:"Comparison was not prepared.");}
 }
 async function savePlan(){
  if(!reviewed||!prepared||locked)return;
  const result=await command({op:"quantum.finance.evaluate",operatorReviewed:true,financeEvidence:{...prepared.request,checkpoint:prepared.context.checkpoint}});
  const run=result?.quantumIntelligence?.recentRuns?.find((r:any)=>r.financeEvidence?.checkpoint===prepared.context.checkpoint);
  if(run){onSaved(run.id);invalidate();}
 }
 return <details className="quantum-finance"><summary>Financial management &amp; capital allocation</summary>
  <p>Compare reviewed company operating figures with future improvement options. No bank connection, transfers, purchases or accounting postings are made.</p>
  {latest?<article className="quantum-recommendation" aria-label="Latest financial report">
   <h4>Latest completed period · {financePeriod(latest.start)} to {financePeriod(latest.end)} (exclusive)</h4>
   <p>{latest.basis==="cash"?"Cash":"Accrual"} basis · revision {latest.revision} · Controller-attested</p>
   <div className="quantum-grid">
    <div><strong>Operating contribution</strong><p>{money(latest.operatingContributionCents)}</p></div>
    <div><strong>Operating margin</strong><p>{latest.operatingMarginPercent===null?"Not applicable":latest.operatingMarginPercent.toFixed(2)+"%"}</p></div>
    <div><strong>Cash headroom at close</strong><p>{money(latest.cashHeadroomCents)}</p></div>
   </div>
   {data.comparison&&<p>Contribution change vs. preceding equal-length, same-basis period: {money(data.comparison.contributionChangeCents)}.</p>}
   <p>Headroom subtracts the reserve and commitments not already covered by it. Available additional spending: $0, regardless of headroom.</p>
  </article>:<p>No saved financial reports. Enter a completed reporting period from your reviewed records; blanks are not assumed to be zero.</p>}
  <details><summary>Record or correct a financial report</summary>
   <form onSubmit={saveReport} onChange={e=>{if(!(e.target instanceof HTMLInputElement&&e.target.name==="attest-finance"))setAttested(false);setReportError("");}}>
    {!!data.reports.length&&<div className="nexus-actions"><button type="button" disabled={locked} onClick={()=>{setDraft(blankReport());setAttested(false);}}>New reporting period</button><button type="button" disabled={locked||!latest} onClick={()=>latest&&revise(latest)}>Correct latest report</button></div>}
    {draft.revision>0&&<p>Correcting exact reporting period, revision {draft.revision}. Provide the time of newer evidence.</p>}
    <div className="quantum-grid">
     <label>Finance period start (UTC)<input required type="date" disabled={locked||draft.revision>0} value={draft.start} onChange={e=>setDraft(d=>({...d,start:e.target.value}))}/></label>
     <label>Finance period end, exclusive (UTC)<input required type="date" disabled={locked||draft.revision>0} value={draft.end} onChange={e=>setDraft(d=>({...d,end:e.target.value}))}/></label>
     <label>Finance evidence time (device local)<input required type="datetime-local" value={draft.observed} disabled={locked} onChange={e=>setDraft(d=>({...d,observed:e.target.value}))}/></label>
     <label>Finance reporting basis<select required value={draft.basis} disabled={locked} onChange={e=>setDraft(d=>({...d,basis:e.target.value}))}><option value="">Select basis</option><option value="cash">Cash</option><option value="accrual">Accrual</option></select></label>
     <label>Finance evidence reference ID<input required pattern="(?:[a-zA-Z0-9_]|-)+" maxLength={80} value={draft.sourceRef} disabled={locked} onChange={e=>setDraft(d=>({...d,sourceRef:e.target.value}))}/></label>
     {amounts.map(([k,label])=><label key={k}>{label}<input required type="number" min="0" max="10000000000" step="0.01" value={draft.values[k]} disabled={locked} onChange={e=>setDraft(d=>({...d,values:{...d.values,[k]:e.target.value}}))}/></label>)}
    </div>
    <p>Use an opaque reference ID, not bank account information. Report non-overlapping, completed periods; enter all amounts explicitly. Direct costs and overhead must not overlap. Do not double-count reserves and commitments.</p>
    <label className="business-check"><input type="checkbox" name="attest-finance" checked={attested} disabled={locked} onChange={e=>setAttested(e.target.checked)}/>I reviewed the financial source for this company and confirm these amounts and reporting basis.</label>
    {reportError&&<p role="alert">{reportError}</p>}
    <div className="nexus-actions"><button type="submit" disabled={locked||!attested}>Save financial report</button></div>
   </form>
  </details>
  {latest&&<details><summary>Compare capital allocation options</summary>
   <p>Use estimates for the entire horizon; a negative revenue change is allowed. Savings do not offset new cash spending. Capital outlays are separate from operating contribution and blocked by the $0 limit.</p>
   <form onSubmit={prepare} onChange={invalidate}>
    <div className="quantum-grid">
     <label>Finance horizon (months)<input required type="number" min="1" max="36" step="1" value={months} disabled={locked} onChange={e=>setMonths(e.target.value)}/></label>
     <label>Finance improvement benchmark (USD)<input required type="number" min="0.01" max="10000000000" step="0.01" value={target} disabled={locked} onChange={e=>setTarget(e.target.value)}/></label>
     <label>Finance available staff-hours<input required type="number" min="0" max="1000000" step="any" value={hours} disabled={locked} onChange={e=>setHours(e.target.value)}/></label>
     <label>Finance downside weighting (0–1)<input required type="number" min="0" max="1" step="any" value={risk} disabled={locked} onChange={e=>setRisk(e.target.value)}/></label>
    </div>
    {options.map((c,i)=><fieldset className="quantum-candidate" key={c.id}><legend>Allocation option {i+1}</legend>
     <div className="quantum-grid">
      <label>Allocation option {i+1} ID<input required pattern="(?:[a-zA-Z0-9_]|-)+" maxLength={80} value={c.key} disabled={locked} onChange={e=>setOptions(old=>old.map(x=>x.id===c.id?{...x,key:e.target.value}:x))}/></label>
      <label>Finance reserved staff-hours<input required type="number" min="0" max="1000000" step="any" value={c.hours} disabled={locked} onChange={e=>setOptions(old=>old.map(x=>x.id===c.id?{...x,hours:e.target.value}:x))}/></label>
     </div>
     <label>Allocation scenarios (probability, revenue change USD, savings USD, new expense USD, capital USD)<textarea required rows={3} maxLength={1600} value={c.scenarios} disabled={locked} placeholder={"0.5, 500, 200, 0, 0\n0.5, -100, 200, 0, 0"} onChange={e=>setOptions(old=>old.map(x=>x.id===c.id?{...x,scenarios:e.target.value}:x))}/></label>
     {options.length>2&&<div className="nexus-actions"><button type="button" disabled={locked} onClick={()=>{invalidate();setOptions(old=>old.filter(x=>x.id!==c.id));}}>Remove allocation option {i+1}</button></div>}
    </fieldset>)}
    {error&&<p role="alert">{error}</p>}
    <div className="nexus-actions"><button type="button" disabled={locked||options.length>=12} onClick={()=>{invalidate();setOptions(old=>[...old,blankOption(optionId.current++)]);}}>Add allocation option</button><button type="submit" disabled={locked}>Prepare allocation comparison</button></div>
   </form>
   {prepared&&<article className="quantum-recommendation" aria-label="Capital allocation review">
    <h4>Review financial assumptions before saving</h4>
    <p>Report revision {prepared.context.source.revision} · {prepared.context.horizonMonths} months · improvement target {money(prepared.context.targetImprovementCents)}. Future estimates are separate from historical figures.</p>
    {prepared.context.candidates.map(c=>{const result=prepared.context.preview.candidates.find(p=>p.strategy===c.key);return <div className="quantum-result" key={c.key}>
     <h5>{c.key} · {result?.eligible?"Within entered limits":result?.blockedReason==="additional-spend-blocked"?"Blocked: additional spending":"Blocked: staff capacity"}</h5>
     <p>Expected estimated operating improvement: {money(c.expectedImprovementCents)} · Downside: {money(c.downsideImprovementCents)}.</p>
     <p>Maximum additional cash outlay: {money(c.maxCashOutlayCents)} · Maximum capital outlay: {money(c.maxCapitalOutlayCents)}.</p>
     <p>Expected target attainment: {result?.expected} / 100 · Downside score: {result?.downside} / 100.</p>
    </div>;})}
    <label className="business-check"><input type="checkbox" checked={reviewed} disabled={locked} onChange={e=>setReviewed(e.target.checked)}/>I reviewed financial evidence, assumptions, costs and capacity. No spending or transfer is authorized.</label>
    <div className="nexus-actions"><button type="button" disabled={locked||!reviewed} onClick={()=>void savePlan()}>Save allocation evaluation</button><button type="button" onClick={invalidate}>Discard allocation comparison</button></div>
   </article>}
  </details>}
 </details>;
}
