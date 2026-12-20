import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
const FORM_NAMES = new Set(['quick-estimate','photo-estimate']);
const statuses = new Set(['pending','verified','qualified','quoted','won','lost','test','spam','duplicate']);
const validId = value => typeof value === 'string' && /^[a-z0-9_-]{1,100}$/i.test(value);
const clean = value => typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(value) ? value.toLowerCase() : '';
const safeChoice = (v, allowed) => allowed.includes(v) ? v : 'Other/unknown';
const SERVICES = ['Recurring house cleaning','Deep cleaning','Move-in / move-out cleaning','Vacation rental turnover','Property Care package','Vacation Rental Turnover package','Full-Service Vacation Rental Cohosting package','Lawn & garden care','Landscaping','Tree services','Routine property maintenance','Property support / other','Property support','Commercial cleaning','Mobile laundry','Vacation rental setup'];
const ZONES = ['Hernando Beach','Weeki Wachee Gardens','Cape Coral','Fort Myers','Other nearby location','Weeki Wachee'];
const qa = /(?:\b(?:internal|qa)\s+test\b|\btest\s+only\b|\bdo not contact\b|\bGWQA[0-9]|\bGW(?:QUICK|PHOTO)[0-9])/i;
export function normalize(raw) {
  const d = raw?.data ?? {};
  if (!validId(raw?.id) || !FORM_NAMES.has(raw.form_name) || typeof raw.created_at !== 'string') throw Error('Invalid submission record');
  const date = new Date(raw.created_at);
  if (!Number.isFinite(date.valueOf())) throw Error('Invalid submission timestamp');
  const test = [raw.name, raw.title, d.name, d.details].some(v => typeof v === 'string' && qa.test(v));
  const state = test ? 'test' : raw.state === 'spam' ? 'spam' : 'pending';
  const req = typeof d.request_id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(d.request_id) ? d.request_id.toLowerCase() : null;
  // PII and original message bodies remain in Netlify; this registry stores only safe fields.
  return {id:raw.id, form:raw.form_name, created:date.toISOString(), request_id:req, state,
    service:safeChoice(d.service,SERVICES), zone:safeChoice(d.city,ZONES),
    source:clean(d.utm_source), medium:clean(d.utm_medium), campaign:clean(d.utm_campaign),
    content:clean(d.utm_content), landing:safeChoice(d.landing_page,['home','commercial-cleaning'])};
}
export function openRegistry(file) {
  if (file !== ':memory:') mkdirSync(dirname(resolve(file)), {recursive:true,mode:0o700});
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS leads (
      id TEXT PRIMARY KEY, form TEXT NOT NULL, created TEXT NOT NULL, request_id TEXT,
      state TEXT NOT NULL, service TEXT NOT NULL, zone TEXT NOT NULL,
      source TEXT NOT NULL, medium TEXT NOT NULL, campaign TEXT NOT NULL, content TEXT NOT NULL, landing TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS lead_request_idx ON leads(request_id);
    CREATE TABLE IF NOT EXISTS lead_transitions (seq INTEGER PRIMARY KEY, id TEXT NOT NULL, from_state TEXT NOT NULL, to_state TEXT NOT NULL, changed TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS ga_reports (start_date TEXT NOT NULL, end_date TEXT NOT NULL, kind TEXT NOT NULL, fetched TEXT NOT NULL, report TEXT NOT NULL, PRIMARY KEY(start_date,end_date,kind));`);
  return db;
}
export function ingest(db, records) {
  if (!Array.isArray(records)) throw Error('Expected submission array');
  const prepared = records.map(normalize);
  const insert = db.prepare('INSERT INTO leads VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING');
  let added = 0;
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const r of prepared) {
      if (db.prepare('SELECT 1 FROM leads WHERE id=?').get(r.id)) continue;
      if (r.request_id && r.state === 'pending' && db.prepare("SELECT 1 FROM leads WHERE request_id=? AND state NOT IN ('test','spam','duplicate')").get(r.request_id)) r.state = 'duplicate';
      added += Number(insert.run(r.id,r.form,r.created,r.request_id,r.state,r.service,r.zone,r.source,r.medium,r.campaign,r.content,r.landing).changes);
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return {received:prepared.length,added,alreadySeen:prepared.length-added};
}
const transitions = {
  pending:['verified','spam','test','duplicate','lost'],
  verified:['qualified','lost','spam','test','duplicate'],
  qualified:['quoted','lost','spam','test','duplicate'],
  quoted:['won','lost','spam','test','duplicate'],
  won:[],lost:[],spam:[],test:[],duplicate:[]
};
export function review(db,id,next) {
  if (!validId(id) || !statuses.has(next)) throw Error('Invalid review');
  db.exec('BEGIN IMMEDIATE');
  try {
    const row=db.prepare('SELECT state FROM leads WHERE id=?').get(id);
    if (!row || !transitions[row.state]?.includes(next)) throw Error('Disallowed lead transition');
    db.prepare('UPDATE leads SET state=? WHERE id=?').run(next,id);
    db.prepare('INSERT INTO lead_transitions(id,from_state,to_state,changed) VALUES(?,?,?,?)').run(id,row.state,next,new Date().toISOString());
    db.exec('COMMIT');
  } catch(e) {db.exec('ROLLBACK');throw e;}
}
const day = d => /^\d{4}-\d{2}-\d{2}$/.test(d||'') && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10)===d;
function validateRange(start,end) {
  if (!day(start)||!day(end)||start>end) throw Error('Use valid start/end dates YYYY-MM-DD');
}
export function summary(db,start,end) {
  validateRange(start,end);
  // Audit intervals here are explicitly UTC. GA property-local dates can differ.
  const rows=db.prepare("SELECT state, COUNT(*) n FROM leads WHERE substr(created,1,10) BETWEEN ? AND ? GROUP BY state").all(start,end);
  const counts=Object.fromEntries([...statuses].map(s=>[s,0]));
  for(const r of rows) counts[r.state]=r.n;
  const verified=counts.verified+counts.qualified+counts.quoted+counts.won;
  const bySource=db.prepare("SELECT CASE WHEN source='' THEN 'unknown' ELSE source END source,state,COUNT(*) n FROM leads WHERE substr(created,1,10) BETWEEN ? AND ? GROUP BY source,state ORDER BY source,state").all(start,end);
  const byServiceZone=db.prepare("SELECT service,zone,state,COUNT(*) n FROM leads WHERE substr(created,1,10) BETWEEN ? AND ? GROUP BY service,zone,state ORDER BY service,zone,state").all(start,end);
  const analytics=db.prepare('SELECT kind,fetched,report FROM ga_reports WHERE start_date=? AND end_date=?').all(start,end).map(r=>({kind:r.kind,fetched:r.fetched,report:JSON.parse(r.report)}));
  return {range:{start,end,submissionTimeZone:'UTC'},counts,verifiedCurrentPipeline:verified,
    received:Object.values(counts).reduce((a,b)=>a+b,0), bySource, byServiceZone, analytics,
    note:'GA key events and stored inquiries are separate. Pending and excluded records are never verified leads. Lost leads may have been verified previously; review audit records for historical funnel counts.'};
}
async function checkedJson(response,provider) {
  if (!response.ok) throw Error(provider+' request failed ('+response.status+')');
  return response.json();
}
export async function readNetlify(formId,token,fetcher=fetch) {
  if (!validId(formId)||!token) throw Error('Netlify form ID and token required');
  const all=[];
  for(let page=1;page<=100;page++) {
    const url=new URL('https://api.netlify.com/api/v1/forms/'+encodeURIComponent(formId)+'/submissions');
    url.searchParams.set('page',String(page));url.searchParams.set('per_page','100');
    const response=await fetcher(url,{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(20000)});
    const rows=await checkedJson(response,'Netlify');
    if (!Array.isArray(rows)) throw Error('Unexpected Netlify response');
    all.push(...rows);
    // Follow only the documented next-page relationship; no arbitrary external URLs.
    const hasNext=/(?:rel="next"|rel=next)/i.test(response.headers.get('link')||'');
    if(!hasNext&&rows.length<100) return all;
    if(!rows.length) return all;
  }
  throw Error('Netlify pagination cap reached; no partial import performed');
}
export async function readAnalytics(property,token,start,end,kind,fetcher=fetch) {
  validateRange(start,end);
  if(!/^\d{1,15}$/.test(property||'')||!token) throw Error('GA property and read-only token required');
  const configs={
    channels:{dimensions:[{name:'sessionDefaultChannelGroup'}],metrics:[{name:'sessions'},{name:'engagedSessions'},{name:'bounceRate'},{name:'keyEvents'}]},
    events:{dimensions:[{name:'eventName'}],metrics:[{name:'eventCount'},{name:'keyEvents'}]},
    landing:{dimensions:[{name:'landingPage'}],metrics:[{name:'sessions'},{name:'engagedSessions'},{name:'keyEvents'}]}
  };
  if(!configs[kind]) throw Error('Unknown GA report');
  const url='https://analyticsdata.googleapis.com/v1beta/properties/'+property+':runReport';
  const rows=[]; let offset=0, last;
  for(let page=0;page<20;page++){
    const response=await fetcher(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({...configs[kind],dateRanges:[{startDate:start,endDate:end}],limit:10000,offset,returnPropertyQuota:true}),redirect:'error',signal:AbortSignal.timeout(20000)});
    last=await checkedJson(response,'Analytics');
    if(last.rowCount===undefined && !(last.rows?.length)) last.rowCount=0;
    if(!Number.isInteger(last.rowCount)||last.rowCount<0) throw Error('Invalid GA report');
    if (last.rows && !Array.isArray(last.rows)) throw Error('Invalid GA rows');
    for(const r of last.rows??[]) {
      // Strip query strings and constrain dimensions to avoid storing accidentally collected PII.
      const dimension=r.dimensionValues?.[0]?.value??'';
      const safe=kind==='landing' ? (['/','/commercial-cleaning','/commercial-cleaning/','/thank-you','/thank-you.html','(not set)'].includes(dimension)?dimension:'Other/unknown') : (/^[a-zA-Z0-9_ ()/-]{1,80}$/.test(dimension)?dimension:'Other/unknown');
      const metrics=(r.metricValues??[]).map(m=>Number(m.value));
      if(metrics.length!==configs[kind].metrics.length||metrics.some(v=>!Number.isFinite(v))) throw Error('Invalid GA metrics');
      rows.push({dimension:safe,metrics});
    }
    offset+=(last.rows??[]).length;
    if(offset>=last.rowCount) return {columns:configs[kind].metrics.map(m=>m.name),rows,rowCount:last.rowCount,metadata:{timeZone:last.metadata?.timeZone??null,thresholded:last.metadata?.subjectToThresholding??null}};
    if(!last.rows?.length) throw Error('GA report incomplete');
  }
  throw Error('GA pagination cap reached; no partial report saved');
}
export function saveAnalytics(db,start,end,kind,report){
  validateRange(start,end);
  db.prepare('INSERT INTO ga_reports VALUES(?,?,?,?,?) ON CONFLICT(start_date,end_date,kind) DO UPDATE SET fetched=excluded.fetched,report=excluded.report').run(start,end,kind,new Date().toISOString(),JSON.stringify(report));
}
async function main(){
  const [cmd,...args]=process.argv.slice(2);
  const file=join(process.cwd(),'.gulf-wing','lead-intelligence.sqlite');
  if(!['import','sync-netlify','sync-ga','summary','pending','review'].includes(cmd)) throw Error('Commands: import <json>; sync-netlify <formId>...; sync-ga <start> <end>; summary <start> <end>; pending; review <id> <state>');
  const db=openRegistry(file);
  try {
    if(cmd==='import') console.log(JSON.stringify(ingest(db,JSON.parse(readFileSync(args[0],'utf8')))));
    if(cmd==='sync-netlify') {
      if(!args.length) throw Error('Specify form IDs');
      const records=[];for(const id of args) records.push(...await readNetlify(id,process.env.GW_NETLIFY_TOKEN));
      console.log(JSON.stringify(ingest(db,records)));
    }
    if(cmd==='sync-ga'){
      const [start,end]=args;const reports=[];
      for(const kind of ['channels','events','landing']) reports.push([kind,await readAnalytics(process.env.GW_GA_PROPERTY,process.env.GW_GA_ACCESS_TOKEN,start,end,kind)]);
      db.exec('BEGIN IMMEDIATE');try {for(const [kind,report] of reports)saveAnalytics(db,start,end,kind,report);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
      console.log('Analytics reports saved; no key event counted as a verified lead.');
    }
    if(cmd==='summary') console.log(JSON.stringify(summary(db,...args),null,2));
    if(cmd==='pending') console.log(JSON.stringify(db.prepare("SELECT id,form,created,service,zone,source,campaign FROM leads WHERE state='pending' ORDER BY created DESC").all(),null,2));
    if(cmd==='review'){review(db,...args);console.log('Review saved. No communication sent.');}
  }finally{db.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href) main().catch(e=>{console.error(e.message);process.exitCode=1;});
