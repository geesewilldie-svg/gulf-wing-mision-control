import test from 'node:test';
import assert from 'node:assert/strict';
import {openRegistry,normalize,ingest,review,summary,readNetlify,readAnalytics,saveAnalytics} from './lead-intelligence.mjs';
const fixture=(id,more={})=>({id,form_name:'quick-estimate',created_at:'2026-12-10T16:00:00Z',data:{service:'Vacation rental turnover',city:'Cape Coral',name:'Example Customer',email:'contact@example.test',phone:'555-0100',details:'Synthetic record',utm_source:'facebook',utm_campaign:'turnovers'},...more});
const uuid='1e21d0ee-edf7-4c94-bc4d-72e1e187ed6f';
test('explicit internal QA excluded and PII discarded',()=>{
 const n=normalize(fixture('a',{data:{name:'QA Test - Do Not Contact',email:'secret@example.test',details:'INTERNAL TEST ONLY'}}));
 assert.equal(n.state,'test');assert.ok(!JSON.stringify(n).includes('secret'));assert.ok(!JSON.stringify(n).includes('INTERNAL TEST'));
});
test('stored submissions do not become verified by default',()=>{
 const db=openRegistry(':memory:');ingest(db,[fixture('a'),fixture('b',{state:'spam'})]);const s=summary(db,'2026-12-01','2026-12-31');
 assert.equal(s.received,2);assert.equal(s.counts.pending,1);assert.equal(s.counts.spam,1);assert.equal(s.verifiedCurrentPipeline,0);db.close();
});
test('repeated imports and repeated request IDs deduplicate',()=>{
 const db=openRegistry(':memory:');const a=fixture('a',{data:{request_id:uuid}});const b=fixture('b',{data:{request_id:uuid}});
 assert.equal(ingest(db,[a,b]).added,2);assert.equal(ingest(db,[a,b]).added,0);assert.equal(summary(db,'2026-12-01','2026-12-31').counts.duplicate,1);db.close();
});
test('review transitions guarded and recorded',()=>{
 const db=openRegistry(':memory:');ingest(db,[fixture('a'),fixture('b',{data:{details:'TEST ONLY'}})]);
 assert.throws(()=>review(db,'b','verified'));assert.throws(()=>review(db,'a','won'));
 for(const s of ['verified','qualified','quoted','won'])review(db,'a',s);
 assert.equal(summary(db,'2026-12-01','2026-12-31').counts.won,1);assert.equal(db.prepare('SELECT COUNT(*) n FROM lead_transitions').get().n,4);db.close();
});
test('invalid record leaves batch unchanged',()=>{
 const db=openRegistry(':memory:');assert.throws(()=>ingest(db,[fixture('a'),fixture('bad',{form_name:'unexpected'})]));assert.equal(summary(db,'2026-12-01','2026-12-31').received,0);db.close();
});
test('Netlify paging and auth failure, GET only',async()=>{
 let pages=0;const got=await readNetlify('formA','fake',async(url,opts)=>{assert.equal(url.host,'api.netlify.com');assert.equal(opts.method,undefined);pages++;return new Response(JSON.stringify([fixture('page'+pages)]),{headers:pages===1?{Link:'<https://api.netlify.com>; rel="next"'}:{}})});
 assert.equal(got.length,2);await assert.rejects(readNetlify('formA','fake',async()=>new Response('{}',{status:401})),/401/);
});
test('GA API aggregate rows kept separate from leads',async()=>{
 const report=await readAnalytics('123','fake','2026-12-01','2026-12-31','events',async(url,opts)=>{assert.equal(url,'https://analyticsdata.googleapis.com/v1beta/properties/123:runReport');assert.equal(JSON.parse(opts.body).dimensions[0].name,'eventName');return new Response(JSON.stringify({rowCount:1,rows:[{dimensionValues:[{value:'form_submit'}],metricValues:[{value:'2'},{value:'2'}]}]}))});
 const db=openRegistry(':memory:');saveAnalytics(db,'2026-12-01','2026-12-31','events',report);const s=summary(db,'2026-12-01','2026-12-31');assert.equal(s.verifiedCurrentPipeline,0);assert.equal(s.analytics[0].report.rows[0].metrics[1],2);db.close();
});
test('suspicious URLs and campaign values restricted',async()=>{
 const n=normalize(fixture('a',{data:{utm_source:'a@example.test',landing_page:'/p?id=1'}}));assert.equal(n.source,'');assert.equal(n.landing,'Other/unknown');
 const r=await readAnalytics('123','fake','2026-12-01','2026-12-31','landing',async()=>new Response(JSON.stringify({rowCount:1,rows:[{dimensionValues:[{value:'/secret@example.test'}],metricValues:[{value:'2'},{value:'1'},{value:'0'}]}]})));
 assert.equal(r.rows[0].dimension,'Other/unknown');
});
test('GA pagination and failure are explicit',async()=>{
 let calls=0;const r=await readAnalytics('123','fake','2026-12-01','2026-12-31','events',async(_,o)=>{assert.equal(JSON.parse(o.body).offset,calls);calls++;return new Response(JSON.stringify({rowCount:2,rows:[{dimensionValues:[{value:'event_'+calls}],metricValues:[{value:'1'},{value:'0'}]}]}))});assert.equal(r.rows.length,2);await assert.rejects(readAnalytics('123','fake','2026-12-01','2026-12-31','events',async()=>new Response('{}',{status:429})),/429/);
});
