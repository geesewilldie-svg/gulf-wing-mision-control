import { useRef, useState, type FormEvent } from "react";
import QuantumFinance,{type FinanceView,type FinanceEvidence,financePeriod} from "./quantum-finance";
import QuantumExecutive,{type ExecutiveView,type ExecutiveEvidence} from "./quantum-executive";
import { scopes } from "@/lib/foundation/contracts";

type Draft = { id: number; key: string; costUsd: string; resources: string; scenarios: string };
type Candidate = {
  strategy: string; eligible: boolean; blockedReason: string | null; costUsd: number;
  resources: number; expected: number; downside: number; uncertainty: number;
  targetChance: number; calibratedTargetChance: number; observedTrials: number; utility: number;
};
type ModelIdentity = { requestedModel: string | null; reportedModel: string | null };
type Proposal = { id:string; at:string; model:ModelIdentity; scoreMeasure:string; resourceUnit:string;
  input:{objective:string; target:number; resourceLimit:number; riskAversion:number;
    candidates:{key:string;costUsd:number;resources:number;scenarios:{probability:number;score:number}[]}[]};
  notes:{key:string;summary:string}[];
};
type BusinessPair={campaignId:string;channel:string;prior:{id:string;revision:number;start:number;end:number;values:Record<string,number|null>};current:{id:string;revision:number;start:number;end:number;values:Record<string,number|null>};availableMetrics:string[];signals:string[]};
type BusinessContext={currentObservationId:string;metric:string;benchmark:number|null;resourceUnit:string;scoreMeasure:string;objective:string;checkpoint:string;pair:BusinessPair;priorScore:number;currentScore:number};
type Run = {
  id: string; at: string; objective: string; target: number; resourceLimit: number; riskAversion: number;
  recommendation: string | null; candidates: Candidate[]; ranking: string[];
  source?:string; financeEvidence?:FinanceEvidence; executiveEvidence?:ExecutiveEvidence; businessEvidence?:BusinessContext; provenance?:{proposalId:string; model:ModelIdentity;scoreMeasure:string;resourceUnit:string;inputEdited:boolean};
  pathways: { expectedOutcome: string[]; downsideProtection: string[]; targetConfidence: string[]; resourceEfficiency: string[] };
};
type Feedback = { id: string; runId: string; strategy: string; actualScore: number; success: boolean };
type ReviewResult = {preferred:string|null;note:string;
  evidenceGaps?:{strategy:string;observedTrials:number}[];
  expectedRanking?:{strategy:string;score:number}[];
  targetRanking?:{strategy:string;chance:number}[];
  sensitivity?:{riskAversion:number;preferred:string|null}[];
  stress?:{strategy:string;targetChance:number}[];
  resourceRanking?:{strategy:string;resources:number}[];
  blocked?:{strategy:string;reason:string}[];
  headroom?:{strategy:string;remaining:number}[]};
type CouncilReview = {runId:string;status:string;reviews:{role:string;name:string;state:string;approvalId?:string;approvalExpires?:number;result?:ReviewResult}[];
  report:null|{agreement:string;baselineRecommendation:string|null;cautions:string[]}};
type AdaptiveGoal={runId:string;objective:string;available:boolean;checkpoint:string;baseline:string|null;confidenceLeader:string|null;
  focus:string|null;disposition:string;newOutcomes:number;additionalSpendUsd:number;obstacles:string[];
  alternatives:{strategy:string;priorChance:number;currentChance:number;observedTrials:number;newTrials:number;misses:number;utility:number;downside:number;resources:number}[];
  blocked:{strategy:string;reason:string}[]};
type QuantumView = { status: string; budgetUsd: number; runCount: number; feedbackCount: number; recentRuns: Run[]; recentFeedback?: Feedback[]; recentProposals?:Proposal[]; reviews?:CouncilReview[]; adaptiveGoals?:AdaptiveGoal[]; finance?:FinanceView; executive?:ExecutiveView; businessComparisons?:{pairCount:number;comparisons:BusinessPair[];limited:boolean;basis:string} };
type Props = { data: QuantumView; locked: boolean; command: (p: Record<string, unknown>) => Promise<any>; openHolding:()=>void; hasHolding:boolean };
const blank = (id: number): Draft => ({ id, key: "", costUsd: "0", resources: "", scenarios: "" });
const percent = (p: number) => (p * 100).toFixed(1) + "%";
const score = (s: number) => Number(s.toFixed(2)).toLocaleString();
const labels: [keyof Run["pathways"], string][] = [
  ["expectedOutcome","Highest expected score"], ["downsideProtection","Best downside protection"],
  ["targetConfidence","Highest calibrated target confidence"], ["resourceEfficiency","Lowest resource use"],
];
function number(value: string, name: string, min: number, max: number) {
  const n = Number(value);
  if (!value.trim() || !Number.isFinite(n) || n < min || n > max)
    throw new Error(name + " must be between " + min + " and " + max + ".");
  return n;
}
function parseOutcomes(value: string, name: string) {
  const rows = value.trim().split(/\r?\n/);
  if (rows.length > 16) throw new Error(name + ": no more than 16 scenarios.");
  const scenarios = rows.map(row => {
    const parts = row.split(",");
    if (parts.length !== 2) throw new Error(name + ": enter one probability, score pair per line.");
    return { probability: number(parts[0],"Probability",0,1), score: number(parts[1],"Score",0,100) };
  });
  if (Math.abs(scenarios.reduce((a,s)=>a+s.probability,0)-1)>1e-6)
    throw new Error(name + ": scenario probabilities must sum to 1.");
  return scenarios;
}
export default function QuantumIntelligence({data,locked,command,openHolding,hasHolding}: Props) {
  const nextId=useRef(3);
  const [objective,setObjective]=useState("");
  const [target,setTarget]=useState("70");
  const [resourceLimit,setResourceLimit]=useState("4");
  const [risk,setRisk]=useState("0.4");
  const [drafts,setDrafts]=useState<Draft[]>(()=>[blank(1),blank(2)]);
  const [error,setError]=useState("");
  const [selected,setSelected]=useState("");
  const [goal,setGoal]=useState("");
  const [scoreMeasure,setScoreMeasure]=useState("");
  const [resourceUnit,setResourceUnit]=useState("");
  const [proposal,setProposal]=useState<Proposal|null>(null);
  const [reviewed,setReviewed]=useState(false);
  const [business,setBusiness]=useState<BusinessContext|null>(null);
  const [businessPair,setBusinessPair]=useState("");
  const [metric,setMetric]=useState("conversion");
  const [benchmark,setBenchmark]=useState("20");
  const [businessUnit,setBusinessUnit]=useState("staff-hours");
  const pairs=data.businessComparisons?.comparisons??[];
  const pair=pairs.find(p=>p.current.id===businessPair)??pairs[0];
  const blocked=locked||data.status!=="available";
  const selectedRun=data.recentRuns.find(r=>r.id===selected)??data.recentRuns[0];
  function update(id:number,k:keyof Omit<Draft,"id">,v:string) {
    setDrafts(old=>old.map(d=>d.id===id?{...d,[k]:v}:d));
    setReviewed(false);
  }
  function discard() {
    setProposal(null);setBusiness(null);setReviewed(false);setError("");
    setDrafts([blank(nextId.current++),blank(nextId.current++)]);
  }
  function loadProposal(p:Proposal) {
    setBusiness(null);setProposal(p);setReviewed(false);setError("");
    setObjective(p.input.objective);setTarget(String(p.input.target));
    setResourceLimit(String(p.input.resourceLimit));setRisk(String(p.input.riskAversion));
    setScoreMeasure(p.scoreMeasure);setResourceUnit(p.resourceUnit);
    setDrafts(p.input.candidates.map(d=>({id:nextId.current++,key:d.key,costUsd:String(d.costUsd),resources:String(d.resources),
      scenarios:d.scenarios.map(s=>s.probability+", "+s.score).join("\n")})));
  }
  async function generate() {
    if(blocked)return;
    setError("");
    try {
      if(!/^[a-zA-Z0-9_-]{1,80}$/.test(objective.trim()))throw Error("Enter an objective ID using letters, numbers, underscores or hyphens.");
      if(!goal.trim()||!scoreMeasure.trim()||!resourceUnit.trim())throw Error("Enter a goal, outcome measure and resource unit before generating strategies.");
      const result=await command({op:"quantum.propose",objective:objective.trim(),goal:goal.trim(),
        scoreMeasure:scoreMeasure.trim(),resourceUnit:resourceUnit.trim(),target:number(target,"Target score",0,100),
        resourceLimit:number(resourceLimit,"Resource limit",0,1000000),riskAversion:number(risk,"Risk aversion",0,1)});
      if(result?.proposal)loadProposal(result.proposal);
    }catch(e){setError(e instanceof Error?e.message:"Could not prepare local AI strategies.");}
  }
  async function loadBusiness(){
    if(blocked||!pair)return;
    setError("");
    try{
      const result=await command({op:"quantum.business.preview",currentObservationId:pair.current.id,metric,benchmark:metric==="leads"?number(benchmark,"Lead benchmark",1,1e12):null,resourceUnit:businessUnit});
      if(result?.businessContext){const b:BusinessContext=result.businessContext;discard();setBusiness(b);setObjective(b.objective);}
    }catch(e){setError(e instanceof Error?e.message:"Could not load business benchmarks.");}
  }
  function example() {
    setProposal(null);setBusiness(null);setReviewed(false);
    setObjective("example-crew-scheduling");setTarget("70");setResourceLimit("4");setRisk("0.4");
    setDrafts([
      {id:nextId.current++,key:"stable",costUsd:"0",resources:"2",scenarios:"0.5, 72\n0.5, 84"},
      {id:nextId.current++,key:"volatile",costUsd:"0",resources:"3",scenarios:"0.5, 40\n0.5, 100"},
      {id:nextId.current++,key:"paid",costUsd:"1",resources:"1",scenarios:"1, 100"}
    ]);setError("");
  }
  async function evaluate(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if(blocked||((proposal||business)&&!reviewed))return;
    setError("");
    try {
      const previous=new Set(data.recentRuns.map(r=>r.id));
      const candidates=drafts.map(d=>({key:d.key.trim(),
        costUsd:number(d.costUsd,"Additional cost",0,1000000),
        resources:number(d.resources,"Resource use",0,1000000),
        scenarios:parseOutcomes(d.scenarios,d.key||"Strategy")}));
      if(new Set(candidates.map(c=>c.key)).size!==candidates.length)throw Error("Every strategy needs a unique identifier.");
      const result=await command({op:"quantum.evaluate",input:{objective:objective.trim(),
        target:number(target,"Target score",0,100),resourceLimit:number(resourceLimit,"Resource limit",0,1000000),
        riskAversion:number(risk,"Risk aversion",0,1),candidates},
        ...(business?{businessEvidence:{currentObservationId:business.currentObservationId,metric:business.metric,benchmark:business.benchmark,resourceUnit:business.resourceUnit,checkpoint:business.checkpoint},operatorReviewed:reviewed}:proposal?{proposalId:proposal.id,operatorReviewed:reviewed}:{})});
      const latest=result?.quantumIntelligence?.recentRuns?.find((r:Run)=>!previous.has(r.id));
      if(latest){setSelected(latest.id);if(proposal||business)discard();}
    } catch(e) {setError(e instanceof Error?e.message:"Invalid evaluation input.");}
  }
  return <section aria-label="Quantum Intelligence control panel" className="quantum-panel">
    <section className="nexus-card">
      <h3>Quantum Intelligence</h3>
      <p>Compare strategies with local, classical scenario analysis. Recommendations are advisory; no actions or paid model requests are sent.</p>
      <dl className="ops-metrics">
        <div><dt>Availability</dt><dd>{data.status}</dd></div>
        <div><dt>Incremental spending limit</dt><dd>${data.budgetUsd}</dd></div>
        <div><dt>Saved evaluations</dt><dd>{data.runCount}</dd></div>
        <div><dt>Attested outcomes</dt><dd>{data.feedbackCount}</dd></div>
      </dl>
      {data.status!=="available"&&<p role="status">Evaluation and feedback are blocked by the current company or emergency-stop policy.</p>}
      <div className="nexus-actions"><button type="button" disabled={blocked} onClick={example}>Load fictional example</button></div>
      <details>
        <summary>Business intelligence benchmarks ({data.businessComparisons?.pairCount??0} comparable periods)</summary>
        <p>Performance Analyst and Campaign Manager evidence. Historical results only; no future revenue, probability or cost is inferred.</p>
        {!pair?<p>No comparable completed periods. Record two adjacent equal-length observations for the same campaign, channel and account.</p>:<>
          <div className="quantum-grid">
            <label>Comparable campaign periods<select value={pair.current.id} onChange={e=>setBusinessPair(e.target.value)} disabled={blocked||!!business||!!proposal}>{pairs.map(p=><option key={p.current.id} value={p.current.id}>{p.campaignId} · {p.channel} · {new Date(p.current.start).toISOString().slice(0,10)} · {p.current.id.slice(0,8)}</option>)}</select></label>
            <label>Business outcome measure<select value={metric} onChange={e=>setMetric(e.target.value)} disabled={blocked||!!business||!!proposal}><option value="conversion">Lead conversion percent</option><option value="margin">Attributed contribution margin percent</option><option value="leads">Lead target attainment</option></select></label>
            {metric==="leads"&&<label>Lead benchmark<input type="number" min="1" step="1" value={benchmark} onChange={e=>setBenchmark(e.target.value)} disabled={blocked||!!business||!!proposal}/></label>}
            <label>Benchmark capacity unit<input value={businessUnit} maxLength={80} onChange={e=>setBusinessUnit(e.target.value)} disabled={blocked||!!business||!!proposal}/></label>
          </div>
          {pair.signals.map(signal=><p key={signal}>{signal}</p>)}
          <p>Available measures: {pair.availableMetrics.join(", ")||"None — incomplete evidence"}.</p>
          <div className="nexus-actions"><button type="button" disabled={blocked||!!business||!!proposal||!pair.availableMetrics.includes(metric)} onClick={()=>void loadBusiness()}>Load business benchmarks</button></div>
        </>}
      </details>
      {business&&<article className="quantum-recommendation" aria-label="Business benchmark review">
        <h4>Review historical business benchmarks</h4>
        <p>{business.scoreMeasure} · Resource unit: {business.resourceUnit}</p>
        <p>Prior normalized score: {score(business.priorScore)} · Current normalized score: {score(business.currentScore)}</p>
        <p>Raw values: {business.pair.prior.values[business.metric]} → {business.pair.current.values[business.metric]}; source revisions {business.pair.prior.revision} and {business.pair.current.revision}. These records are Controller-attested, not independently audited.</p>
        <p>Enter prospective strategies and probabilities yourself. Historical changes do not predict future results.</p>
        <button type="button" onClick={discard}>Discard business benchmarks</button>
      </article>}
      {data.finance&&<QuantumFinance data={data.finance} locked={blocked} command={command} onSaved={setSelected}/>}
      {data.executive&&<QuantumExecutive data={data.executive} locked={blocked} command={command} onSaved={setSelected} openHolding={openHolding} hasHolding={hasHolding}/>}
      <form onSubmit={evaluate} onChange={e=>{if(error)setError("");const target:EventTarget=e.target;if(!(target instanceof HTMLInputElement&&target.name==="quantum-operator-review"))setReviewed(false);}}>
        <h4>Decision setup</h4>
        {error&&<p role="alert">{error}</p>}
        <div className="quantum-grid">
          <label>Objective ID<input required maxLength={80} pattern="(?:[a-zA-Z0-9_]|-)+" value={objective} onChange={e=>setObjective(e.target.value)} disabled={blocked||!!proposal||!!business} placeholder="crew-scheduling"/></label>
          <label>Target score (0–100)<input required type="number" min="0" max="100" step="any" value={target} onChange={e=>setTarget(e.target.value)} disabled={blocked}/></label>
          <label>Resource limit<input required type="number" min="0" max="1000000" step="any" value={resourceLimit} onChange={e=>setResourceLimit(e.target.value)} disabled={blocked}/></label>
          <label>Risk aversion (0–1)<input required type="number" min="0" max="1" step="any" value={risk} onChange={e=>setRisk(e.target.value)} disabled={blocked}/></label>
        </div>
        <details>
          <summary>Generate strategies with NEXUS AI</summary>
          <p>Uses the configured local model only. Only the typed decision details are sent to the local model; no company files or external providers. The results are unverified estimates for your review.</p>
          <label>Decision goal<textarea rows={3} maxLength={600} value={goal} onChange={e=>setGoal(e.target.value)} disabled={blocked||!!proposal||!!business} placeholder="What decision should NEXUS compare?"/></label>
          <div className="quantum-grid">
            <label>Outcome measure (score 0–100)<input maxLength={120} value={scoreMeasure} onChange={e=>setScoreMeasure(e.target.value)} disabled={blocked||!!proposal||!!business} placeholder="Guest-ready quality"/></label>
            <label>Resource unit<input maxLength={80} value={resourceUnit} onChange={e=>setResourceUnit(e.target.value)} disabled={blocked||!!proposal||!!business} placeholder="crew-hours"/></label>
          </div>
          <div className="nexus-actions">
            <button type="button" disabled={blocked||!!proposal||!!business} onClick={()=>void generate()}>Generate local AI draft</button>
            {data.recentProposals?.[0]&&!proposal&&!business&&<button type="button" disabled={blocked} onClick={()=>loadProposal(data.recentProposals![0])}>Resume latest AI draft</button>}
          </div>
        </details>
        {proposal&&<article className="quantum-recommendation" aria-label="Local AI draft review">
          <h4>Local AI draft — review required</h4>
          <p>Requested model: {proposal.model.requestedModel??"Not reported"} · Reported model: {proposal.model.reportedModel??"Not reported"}</p>
          <p>Outcome measure: {proposal.scoreMeasure} · Resource unit: {proposal.resourceUnit}</p>
          <p>Original AI strategy notes (unverified):</p>
          {proposal.notes.map(n=><p key={n.key}><strong>{n.key}:</strong> {n.summary}</p>)}
          <p>Check the cost, resource, and outcome assumptions below. Edit anything unsupported before marking this draft reviewed.</p>
          <div className="nexus-actions"><button type="button" disabled={blocked} onClick={discard}>Discard AI draft</button></div>
        </article>}
        <p>Use one consistent 0–100 outcome measure and resource unit for all strategies. Enter assumed scenario probabilities from 0 to 1, totaling 1 per strategy.</p>
        {drafts.map((d,i)=><fieldset className="quantum-candidate" key={d.id}>
          <legend>Strategy {i+1}</legend>
          <div className="quantum-grid">
            <label>Strategy {i+1} ID<input required maxLength={80} pattern="(?:[a-zA-Z0-9_]|-)+" value={d.key} onChange={e=>update(d.id,"key",e.target.value)} disabled={blocked}/></label>
            <label>Additional cost (USD)<input required type="number" min="0" max="1000000" step="any" value={d.costUsd} onChange={e=>update(d.id,"costUsd",e.target.value)} disabled={blocked}/></label>
            <label>Resources used<input required type="number" min="0" max="1000000" step="any" value={d.resources} onChange={e=>update(d.id,"resources",e.target.value)} disabled={blocked}/></label>
          </div>
          <label>Scenario outcomes (probability, score)<textarea required rows={3} maxLength={1200} value={d.scenarios} onChange={e=>update(d.id,"scenarios",e.target.value)} disabled={blocked} placeholder={"0.5, 72\n0.5, 84"}/></label>
          <div className="nexus-actions"><button type="button" disabled={blocked||drafts.length<=2} onClick={()=>{setReviewed(false);setDrafts(old=>old.filter(x=>x.id!==d.id));}}>Remove strategy {i+1}</button></div>
        </fieldset>)}
        {(proposal||business)&&<label className="business-check"><input type="checkbox" name="quantum-operator-review" checked={reviewed} onChange={e=>setReviewed(e.target.checked)} disabled={blocked}/>{business?"I reviewed the business benchmarks and separately entered future costs, resources and probabilities as assumptions.":"I reviewed these AI-generated estimates, including every cost and probability."}</label>}
        <div className="nexus-actions">
          <button type="button" disabled={blocked||drafts.length>=12} onClick={()=>{const draft=blank(nextId.current++);setReviewed(false);setDrafts(old=>[...old,draft]);}}>Add strategy</button>
          <button type="submit" disabled={blocked||!!(proposal||business)&&!reviewed}>Evaluate strategies</button>
        </div>
      </form>
    </section>
    <section className="nexus-card" aria-label="Quantum evaluation results">
      <h3>Evaluation results</h3>
      {!selectedRun?<p>No evaluations saved for this company yet.</p>:<>
        <label>Saved evaluation<select value={selectedRun.id} onChange={e=>setSelected(e.target.value)} disabled={locked}>
          {data.recentRuns.map(r=><option key={r.id} value={r.id}>{r.objective.length>18?r.objective.slice(0,17)+"…":r.objective} · {new Date(r.at).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit",second:"2-digit"})}</option>)}
        </select></label>
        <p>Objective: {selectedRun.objective} · Saved {new Date(selectedRun.at).toLocaleString()}</p>
        {selectedRun.executiveEvidence&&<article className="quantum-recommendation"><h4>Reviewed executive decision</h4><p>{selectedRun.executiveEvidence.source.title} · {selectedRun.executiveEvidence.source.venture} · revision {selectedRun.executiveEvidence.source.revision} · {selectedRun.executiveEvidence.horizonMonths} months.</p><p>{selectedRun.executiveEvidence.scoreMeasure} · {selectedRun.executiveEvidence.resourceUnit}. Estimated contribution only; no actual accounting or launch approval.</p></article>}
        {selectedRun.financeEvidence&&<article className="quantum-recommendation"><h4>Reviewed financial allocation</h4><p>Historical reporting period {financePeriod(selectedRun.financeEvidence.source.start)} to {financePeriod(selectedRun.financeEvidence.source.end)} (exclusive), revision {selectedRun.financeEvidence.source.revision} · {selectedRun.financeEvidence.horizonMonths} months.</p><p>{selectedRun.financeEvidence.scoreMeasure} · {selectedRun.financeEvidence.resourceUnit}. Estimated operating improvements only; no funding or transfers authorized.</p></article>}
        {selectedRun.businessEvidence&&<p>Source: Reviewed historical business benchmarks · {selectedRun.businessEvidence.scoreMeasure} · {score(selectedRun.businessEvidence.priorScore)} → {score(selectedRun.businessEvidence.currentScore)} · Future scenarios are assumptions.</p>}
        {selectedRun.provenance&&<p>Source: Local AI, operator-reviewed · Model: {selectedRun.provenance.model.requestedModel??"Not reported"} · Measure: {selectedRun.provenance.scoreMeasure} · Unit: {selectedRun.provenance.resourceUnit}{selectedRun.provenance.inputEdited?" · Assumptions edited by operator":""}</p>}
        <article className="quantum-recommendation">
          <h4>Recommended strategy</h4>
          <p className="quantum-recommended-value">{selectedRun.recommendation??"No eligible strategy"}</p>
          <p>Target score: {selectedRun.target} · Resource limit: {selectedRun.resourceLimit} · Risk aversion: {selectedRun.riskAversion}</p>
          <p>{selectedRun.ranking.length?"Ranked by risk-adjusted score; additional spending is blocked.":"All strategies exceeded an entered cost or resource constraint."}</p>
        </article>
        <h4>Independent reasoning pathways</h4>
        <dl className="ops-metrics">
          {labels.map(([key,label])=><div key={key}><dt>{label}</dt><dd>{selectedRun.pathways[key][0]??"None"}</dd></div>)}
        </dl>
        <h4>Strategy comparison</h4>
        {selectedRun.candidates.map(c=><article className="quantum-result" key={c.strategy}>
          <h4>{c.strategy} · {c.eligible?"Eligible":c.blockedReason==="additional-spend-blocked"?"Blocked: additional spending":"Blocked: resource limit"}</h4>
          <dl className="ops-metrics">
            <div><dt>Expected score</dt><dd>{score(c.expected)}</dd></div>
            <div><dt>Worst case</dt><dd>{score(c.downside)}</dd></div>
            <div><dt>Uncertainty (SD)</dt><dd>{score(c.uncertainty)}</dd></div>
            <div><dt>Scenario target chance</dt><dd>{percent(c.targetChance)}</dd></div>
            <div><dt>Calibrated target chance</dt><dd>{percent(c.calibratedTargetChance)} ({c.observedTrials} outcomes)</dd></div>
            <div><dt>Risk-adjusted score</dt><dd>{score(c.utility)}</dd></div>
            <div><dt>Resources</dt><dd>{score(c.resources)}</dd></div>
            <div><dt>Entered cost</dt><dd>${c.costUsd.toLocaleString()}</dd></div>
          </dl>
        </article>)}
        <p>Probabilities are supplied assumptions, not independently validated predictions. Calibration uses attested actual outcomes for matching objective, strategy and target.</p>
        <QuantumCouncil key={'council-'+selectedRun.id} run={selectedRun} review={data.reviews?.find(r=>r.runId===selectedRun.id)} locked={blocked} command={command}/>
        {data.adaptiveGoals?.filter(v=>v.runId===selectedRun.id).map(v=><AdaptiveGoalPanel key={v.checkpoint} view={v} locked={blocked||!v.available} command={command}/>)}
        <OutcomeForm key={selectedRun.id} run={selectedRun} feedback={(data.recentFeedback??[]).filter(f=>f.runId===selectedRun.id)} locked={blocked} command={command}/>
      </>}
    </section>
  </section>;
}
function OutcomeForm({run,feedback,locked,command}:{run:Run;feedback:Feedback[];locked:boolean;command:Props["command"]}) {
  const eligible=run.candidates.filter(c=>c.eligible&&!feedback.some(f=>f.strategy===c.strategy));
  const [strategy,setStrategy]=useState("");
  const [actual,setActual]=useState("");
  const [reference,setReference]=useState("");
  const [verified,setVerified]=useState(false);
  const selected=eligible.some(c=>c.strategy===strategy)?strategy:eligible[0]?.strategy??"";
  async function save(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();if(locked||!selected||!verified)return;
    const result=await command({op:"quantum.feedback",runId:run.id,strategy:selected,
      actualScore:Number(actual),evidenceRef:reference.trim(),operatorVerified:true});
    if(result){setActual("");setReference("");setVerified(false);}
  }
  return <section aria-label="Record operator-attested outcome">
    <h4>Outcome evidence</h4>
    {feedback.map(f=><p key={f.id}>{f.strategy}: actual score {score(f.actualScore)} · {f.success?"Target met":"Target not met"} · Operator-attested</p>)}
    {!eligible.length?<p>No eligible strategy remains available for new feedback.</p>:<form onSubmit={save}>
      <label>Strategy actually used<select required value={selected} onChange={e=>setStrategy(e.target.value)} disabled={locked}>
        {eligible.map(c=><option key={c.strategy}>{c.strategy}</option>)}</select></label>
      <label>Observed score (0–100)<input required type="number" min="0" max="100" step="any" value={actual} onChange={e=>setActual(e.target.value)} disabled={locked}/></label>
      <label>Evidence record ID<input required pattern="(?:[a-zA-Z0-9_]|-)+" maxLength={80} value={reference} onChange={e=>setReference(e.target.value)} disabled={locked} placeholder="local-record-001"/></label>
      <label className="business-check"><input type="checkbox" required checked={verified} onChange={e=>setVerified(e.target.checked)} disabled={locked}/>I verified this observed result against the referenced record.</label>
      <div className="nexus-actions"><button type="submit" disabled={locked||!verified}>Record outcome</button></div>
    </form>}
  </section>;
}

function QuantumCouncil({run,review,locked,command}:{run:Run;review?:CouncilReview;locked:boolean;command:Props["command"]}) {
  const status=review?.status;
  const active=status==="pending";
  return <section aria-label="Quantum agent coordination">
    <h4>Agent coordination</h4>
    <p>Three local specialists independently review this saved evaluation: outcome evidence, risk assumptions and resource constraints. Their calculations use the same estimates, not independent model responses. No spending or strategy execution.</p>
    {!review?<div className="nexus-actions">
      <button type="button" disabled={locked} onClick={()=>void command({op:"quantum.coordinate",runId:run.id})}>Request specialist review</button>
    </div>:<>
      <p role="status">{status==="completed"?"Specialist review complete":active?"Review pending — approve exact jobs if required, run the local operations worker, then refresh.":status==="policy-changed-or-expired"?"Review stopped because policy changed or the review expired. Evaluate a fresh decision to request another review.":"Review incomplete — a specialist was denied, expired or failed. No combined report was created."}</p>
      {review.report&&<article className="quantum-recommendation">
        <h4>Combined advisory assessment</h4>
        <p><strong>{review.report.agreement==="aligned-with-baseline"?"All specialists align with the baseline recommendation":review.report.agreement==="no-eligible-strategy"?"No eligible strategy":"Specialists identify competing tradeoffs"}</strong></p>
        <p>Baseline recommendation: {review.report.baselineRecommendation??"None"}</p>
        {review.report.cautions.map(c=><p key={c}>{c}</p>)}
        <p>Agreement does not verify the estimates. No strategy was automatically selected or dispatched.</p>
      </article>}
      {review.reviews.map(r=><article className="quantum-result" key={r.role}>
        <h4>{r.name}</h4>
        <p>Status: {r.state}</p>
        {r.approvalId&&active&&<>
          <p>Approve only the internal review of this saved evaluation. Approval expires {new Date(r.approvalExpires!).toLocaleString()}.</p>
          <div className="nexus-actions">
            <button type="button" disabled={locked} onClick={()=>void command({op:"approval.decide",id:r.approvalId,allow:true})}>Approve specialist review</button>
            <button type="button" disabled={locked} onClick={()=>void command({op:"approval.decide",id:r.approvalId,allow:false})}>Deny specialist review</button>
          </div>
        </>}
        {r.result&&<>
          <p>Preferred strategy: <strong>{r.result.preferred??"None"}</strong></p>
          <p>{r.result.note}</p>
          <details>
            <summary>Review findings</summary>
            {r.result.expectedRanking?.map(x=><p key={x.strategy}>{x.strategy}: expected score {score(x.score)}</p>)}
            {r.result.targetRanking?.map(x=><p key={x.strategy}>{x.strategy}: calibrated target chance {percent(x.chance)}</p>)}
            {r.result.evidenceGaps?.map(x=><p key={x.strategy}>{x.strategy}: {x.observedTrials} attested outcomes — more evidence needed</p>)}
            {r.result.sensitivity?.map(x=><p key={x.riskAversion}>Risk aversion {x.riskAversion}: {x.preferred??"None"}</p>)}
            {r.result.stress?.map(x=><p key={x.strategy}>{x.strategy}: target chance after 10-point score reduction {percent(x.targetChance)}</p>)}
            {r.result.resourceRanking?.map(x=><p key={x.strategy}>{x.strategy}: resources {score(x.resources)}</p>)}
            {r.result.headroom?.map(x=><p key={x.strategy}>{x.strategy}: remaining resource capacity {score(x.remaining)}</p>)}
            {r.result.blocked?.map(x=><p key={x.strategy}>{x.strategy}: {x.reason==="additional-spend-blocked"?"Additional spending blocked":"Resource limit exceeded"}</p>)}
          </details>
        </>}
      </article>)}
      <div className="nexus-actions"><button type="button" disabled={locked} onClick={()=>void command({op:"status.refresh"})}>Refresh specialist review</button></div>
    </>}
  </section>;
}

function AdaptiveGoalPanel({view,locked,command}:{view:AdaptiveGoal;locked:boolean;command:Props["command"]}){
  const [workspace,setWorkspace]=useState("");
  const [saved,setSaved]=useState(false);
  const label=view.disposition==="validate-alternative"?"Validate an alternative before changing course":view.disposition==="recheck-baseline"?"Recheck the baseline against observed misses":view.disposition==="no-eligible-strategy"?"Prepare a feasible zero-cost evaluation":"Review the original approach";
  return <section className="quantum-result" aria-label="Adaptive goal planning">
    <h4>Adaptive goal planning</h4>
    <p>This checkpoint uses the original evaluation, completed specialist review and current matching outcome evidence. The original risk-adjusted decision is preserved.</p>
    <dl className="ops-metrics">
      <div><dt>Baseline recommendation</dt><dd>{view.baseline??"None"}</dd></div>
      <div><dt>Current confidence leader</dt><dd>{view.confidenceLeader??"None"}</dd></div>
      <div><dt>Next validation focus</dt><dd>{view.focus??"None"}</dd></div>
      <div><dt>New attested outcomes</dt><dd>{view.newOutcomes}</dd></div>
    </dl>
    <p><strong>{label}</strong></p>
    {view.alternatives.map(c=><p key={c.strategy}>{c.strategy}: calibrated target chance {percent(c.priorChance)} → {percent(c.currentChance)}, {c.observedTrials} attested outcomes ({c.misses} missed target).</p>)}
    {view.obstacles.map(o=><p key={o}>{o}</p>)}
    {view.blocked.map(c=><p key={c.strategy}>{c.strategy}: {c.reason==="additional-spend-blocked"?"Additional spending blocked":"Resource limit exceeded"}</p>)}
    {!view.available&&<p role="status">Adaptive tasks are blocked by the current company or coordinator policy.</p>}
    <p>Choose the Foundation workspace that should hold this private advisory plan. Scopes are not separate company logins. The task must be queued in Foundation; it does not invoke a model, spend money or execute a strategy.</p>
    <label>Goal task workspace<select aria-label="Goal task workspace" value={workspace} disabled={locked} onChange={e=>{setWorkspace(e.target.value);setSaved(false);}}>
      <option value="">Choose workspace</option>
      {scopes.map(s=><option key={s} value={s}>{s}</option>)}
    </select></label>
    <div className="nexus-actions">
      <button type="button" disabled={locked||!workspace} onClick={async()=>{const r=await command({op:"quantum.goal.task",runId:view.runId,checkpoint:view.checkpoint,scope:workspace});setSaved(!!r?.goalTaskId);}}>Save adaptive goal task</button>
      <button type="button" disabled={locked} onClick={()=>void command({op:"status.refresh"})}>Refresh evidence</button>
    </div>
    {saved&&<p role="status">Checkpoint task saved in Foundation. Open Foundation → Durable work to review and queue it. Repeated saves of the same context and workspace reuse the task.</p>}
  </section>;
}
