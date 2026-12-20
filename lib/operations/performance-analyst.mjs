import { businessQuantumView } from "./quantum-business.mjs";
import { OpsError, date, id, text, hash } from "./csv.mjs";

export const performanceAgent=["performance-analyst","Performance Analyst","Intelligence","summary"];
export const performanceSpecialists=Object.freeze({
  evidence:"Measurement Evidence Steward",
  campaigns:"Campaign Effectiveness Analyst",
  conversions:"Conversion Funnel Analyst",
  finance:"Revenue & Return Analyst",
});
const DAY=86400000;
const metrics=["impressions","clicks","leads","won","revenueCents","spendCents","directCostCents"];
const reject=(status,message)=>{throw new OpsError(status,message);};
const recordKind="performance-observation";
function utcDate(value){
  const parsed=date(value);
  if(!parsed)reject(400,"Both UTC reporting dates are required.");
  return Date.parse(parsed+"T00:00:00Z");
}
function numberOrNull(v){
  if(v===undefined||v===null)return null;
  if(!Number.isSafeInteger(v)||v<0||v>1e12)reject(400,"Metrics must be nonnegative integers (money in cents), or null.");
  return v;
}
function fraction(n,d){return n===null||d===null||d<=0?null:Math.round(n/d*10000)/10000;}
function exclusiveOverlap(a,b){return a.start<b.end&&b.start<a.end;}
function similar(a,b){return a.campaignId===b.campaignId&&a.channel===b.channel&&a.account===b.account;}
function digest(a){const {revision,recordedAt,recordedBy,...evidence}=a;return hash(evidence);}

// Exact completed UTC period, same unique campaign/cohort, attested by Controller.
// Missing values stay null, and a revision requires an explicit evidence update.
export function recordPerformance(store,t,p,actor,now=Date.now()){
  store.tenant(t);
  const allowed=new Set(["op","tenant","campaignId","channel","account","startDate","endDate","observedAt","source","reference","currency","verified","revision",...metrics]);
  if(Object.keys(p).some(k=>!allowed.has(k)))reject(400,"Unexpected observation field.");
  if(p.verified!==true)reject(400,"An evidence-backed Controller attestation is required.");
  const campaignId=id(p.campaignId),channel=text(p.channel,80),account=text(p.account,120);
  const source=text(p.source,180),reference=text(p.reference,500),currency=p.currency;
  if(currency!=="USD")reject(400,"Use USD amounts in integer cents; other currencies are not supported.");
  const start=utcDate(p.startDate),end=utcDate(p.endDate);
  if(start>=end||end>now||end-start>366*DAY)reject(400,"Use a completed reporting period of 1–366 days (exclusive end).");
  const observedAt=typeof p.observedAt==="string"?Date.parse(p.observedAt):NaN;
  if(!Number.isFinite(observedAt)||observedAt<end||observedAt>now)reject(400,"Use the actual evidence observation time, after the completed period.");
  const values=Object.fromEntries(metrics.map(k=>[k,numberOrNull(p[k])]));
  if(metrics.every(k=>values[k]===null))reject(400,"At least one observed metric is required.");
  if(values.won!==null&&values.leads!==null&&values.won>values.leads)reject(400,"Won customers cannot exceed unique leads in the same cohort.");
  const key=hash([campaignId,channel,account,start,end]);
  const old=store.get(t,recordKind,key);
  const record={id:key,campaignId,channel,account,start,end,observedAt,source,reference,currency,...values,
    revision:(old?.revision??0)+1,recordedAt:now,recordedBy:text(actor,100)};
  if(old&&digest(old)===digest(record))return old;
  if(!Number.isSafeInteger(p.revision)||p.revision!==(old?.revision??0))reject(409,"Refresh the current evidence revision before changing it.");
  if(old&&observedAt<=old.observedAt)reject(409,"Corrections require newer evidence.");
  const rows=store.list(t,recordKind);
  for(const row of rows){
    if(row.id!==key&&similar(row,record)&&exclusiveOverlap(row,record))reject(409,"Overlapping periods for the same campaign/account/channel are not additive.");
  }
  if(!old&&rows.length>=1000)reject(413,"Observation limit reached; review retained evidence before adding records.");
  store.put(t,recordKind,key,record);
  store.audit(t,actor,"performance.observation-recorded",key);
  return record;
}

function ratios(r){
  const net=r.revenueCents===null||r.spendCents===null||r.directCostCents===null?null:r.revenueCents-r.spendCents-r.directCostCents;
  const investment=net===null?null:r.spendCents+r.directCostCents;
  return {
    clickRate:fraction(r.clicks,r.impressions),leadConversion:fraction(r.won,r.leads),
    costPerLeadCents:r.spendCents===null||!r.leads?null:Math.round(r.spendCents/r.leads),
    customerAcquisitionCostCents:r.spendCents===null||!r.won?null:Math.round(r.spendCents/r.won),
    returnOnAdSpend:fraction(r.revenueCents,r.spendCents),
    attributedContributionCents:net,attributedCostROI:fraction(net,investment),
  };
}
function notes(r,m,baseline){
  const out=[];
  if(metrics.some(k=>r[k]===null))out.push("Missing reported metrics are unknown; obtain the source report or ledger.");
  if(r.leads!==null&&r.leads>0&&r.won===0)out.push("Review lead quality, qualification and follow-up; this cohort has no recorded wins.");
  if(r.spendCents!==null&&r.spendCents>0&&r.leads===0)out.push("Review targeting and landing-page conversion before proposing more spend.");
  if(m.attributedContributionCents!==null&&m.attributedContributionCents<0)out.push("Review attributed cost and margin; avoid increasing spend without approval.");
  if(baseline&&m.leadConversion!==null&&baseline.leadConversion!==null&&m.leadConversion<baseline.leadConversion)out.push("Conversion fell versus the immediately preceding equal-length period; investigate the funnel.");
  if(baseline&&m.costPerLeadCents!==null&&baseline.costPerLeadCents!==null&&m.costPerLeadCents>baseline.costPerLeadCents)out.push("Cost per lead increased versus the comparable prior period; review channel performance.");
  if(!out.length)out.push("Continue monitoring comparable reporting periods; no action is authorized by this report.");
  return out;
}
export function performanceView(store,t,now=Date.now()){
  store.tenant(t);
  const rows=store.list(t,recordKind).sort((a,b)=>b.end-a.end||a.id.localeCompare(b.id));
  const campaigns=rows.map(r=>{
    const m=ratios(r);
    const earlier=rows.find(a=>similar(a,r)&&a.end===r.start&&a.end-a.start===r.end-r.start);
    const baseline=earlier?{observationId:earlier.id,...ratios(earlier)}:null;
    return {...r,metrics:m,baseline,recommendations:notes(r,m,baseline)};
  });
  const leads=store.list(t,"lead").filter(l=>!l.mergedInto);
  const crm={total:leads.length,qualified:leads.filter(l=>l.score>=75).length,
    estimates:leads.filter(l=>l.stage==="estimate").length,won:leads.filter(l=>l.stage==="won").length,
    lost:leads.filter(l=>l.stage==="lost").length,responded:leads.filter(l=>l.responded===true).length,
    snapshotWinShare:fraction(leads.filter(l=>l.stage==="won").length,leads.length),
    basis:"Current non-merged CRM records; win share is not a dated cohort conversion rate or revenue."};
  const statuses=store.list(t,"compliance-history");
  const recordedOutcomes=Object.fromEntries(["published","pending","uncertain","removed","declined"].map(s=>[s,statuses.filter(h=>h.status===s).length]));
  const evidence={observationCount:rows.length,completeCount:rows.filter(r=>metrics.every(k=>r[k]!==null)).length,
    incompleteCount:rows.filter(r=>metrics.some(k=>r[k]===null)).length,
    recordedOutcomes,confirmedAcquisitionReceipts:store.list(t,"acquisition-receipt").filter(x=>x.state==="confirmed").length,
    basis:"Historical evidence only; recorded publishing and delivery receipts do not measure reach, current platform activity or conversions."};
  const warnings=["No live platform, billing or ad connector is implied. All records are company-scoped.",
    "No cross-campaign totals: attribution may overlap. Compare the same campaign, account and channel with equal-length adjacent periods only.",
    "Reported revenue and costs are Controller-attested, not independently reconciled accounting figures."];
  if(!rows.length)warnings.push("No campaign metric observations; revenue, spend and ROI remain unknown.");
  return {at:now,state:rows.length?"evidence-available":"needs-campaign-evidence",crm,evidence,campaigns,warnings,quantumBusiness:businessQuantumView(store,t,rows),budget:0};
}

export function performanceCycle(store,t,agent,now=Date.now()){
  const v=performanceView(store,t,now);
  const summaryRows=v.campaigns.slice(0,50).map(r=>({
    observationId:r.id,campaignId:r.campaignId,channel:r.channel,start:r.start,end:r.end,observedAt:r.observedAt,
    currency:r.currency,reported:Object.fromEntries(metrics.map(k=>[k,r[k]])),
    metrics:r.metrics,baseline:r.baseline,recommendations:r.recommendations,
  }));
  let section={};
  switch(agent.parentId?(agent.parentId===performanceAgent[0]?agent.taskKey:"unrecognized"):"root"){
    case "root": section={crm:v.crm,evidence:v.evidence,campaigns:summaryRows,warnings:v.warnings};break;
    case "evidence": section={evidence:v.evidence,warnings:v.warnings};break;
    case "campaigns": section={campaigns:summaryRows.map(({observationId,campaignId,channel,start,end,metrics,recommendations,baseline})=>({observationId,campaignId,channel,start,end,clickRate:metrics.clickRate,costPerLeadCents:metrics.costPerLeadCents,baselineClickRate:baseline?.clickRate??null,recommendations}))};break;
    case "conversions": section={crm:v.crm,campaigns:summaryRows.map(r=>({observationId:r.observationId,leadConversion:r.metrics.leadConversion,leads:r.reported.leads,won:r.reported.won}))};break;
    case "finance": section={campaigns:summaryRows.map(r=>({observationId:r.observationId,currency:r.currency,revenueCents:r.reported.revenueCents,spendCents:r.reported.spendCents,directCostCents:r.reported.directCostCents,returnOnAdSpend:r.metrics.returnOnAdSpend,attributedContributionCents:r.metrics.attributedContributionCents,attributedCostROI:r.metrics.attributedCostROI,customerAcquisitionCostCents:r.metrics.customerAcquisitionCostCents}))};break;
    default: section={warnings:["Unrecognized specialist scope; no analytical record returned."]};
  }
  return {state:"internal-performance-analysis",evidenceState:v.state,at:now,agent:agent.name,environment:store.environment,
    reportedPeriods:v.campaigns.length,summaryLimited:v.campaigns.length>50,...section,...(["root","evidence","campaigns","conversions","finance"].includes(agent.parentId?(agent.parentId===performanceAgent[0]?agent.taskKey:"unrecognized"):"root")?{quantumBusiness:v.quantumBusiness}:{}),budget:0,sent:0,published:0,spendAuthorized:0};
}
