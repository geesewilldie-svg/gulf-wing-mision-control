import {test,expect} from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {listMorningSnapshots,publishMorningSnapshot} from '../lib/server/morning-brief-snapshot';
import {fixtureRole,fixtureCookieHeader} from './helpers/access';
const saved={version:1 as const,date:'2034-01-02',timezone:'America/New_York',generatedAt:'2034-01-02T12:00:00.000Z',targetTime:'06:30',late:false,text:'Private retained text MUST_NOT_RETURN_IN_CATALOG',sources:['Private source MUST_NOT_RETURN_IN_CATALOG']};
const hash=(date:string,zone:string)=>createHash('sha256').update(JSON.stringify([date,zone])).digest('hex')+'.json';
async function isolated(run:(dir:string)=>Promise<void>){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'brief-catalog-')),prior=process.env.GW_SYNC_DATA_DIR;process.env.GW_SYNC_DATA_DIR=dir;try{await run(dir)}finally{if(prior===undefined)delete process.env.GW_SYNC_DATA_DIR;else process.env.GW_SYNC_DATA_DIR=prior;await fs.rm(dir,{recursive:true,force:true})}}
test('catalog projects newest exact-zone metadata, preserves corrupt/oversized/wrong-identity/symlink records',async()=>isolated(async dir=>{
 expect((await listMorningSnapshots(saved.timezone)).items).toEqual([]);
 for(const date of ['2034-01-01','2034-01-03','2034-01-02'])await publishMorningSnapshot({...saved,date});
 await publishMorningSnapshot({...saved,timezone:'UTC'});
 const parent=path.join(dir,'morning-brief-snapshots');
 await fs.writeFile(path.join(parent,'a'.repeat(64)+'.json'),'private corrupt bytes');
 await fs.writeFile(path.join(parent,'b'.repeat(64)+'.json'),JSON.stringify(saved));
 await fs.writeFile(path.join(parent,'c'.repeat(64)+'.json'),'x'.repeat(300001));
 const external=path.join(dir,'external-private.json');await fs.writeFile(external,JSON.stringify({...saved,date:'2034-01-04'}));
 await fs.symlink(external,path.join(parent,hash('2034-01-04',saved.timezone)));
 const result=await listMorningSnapshots(saved.timezone);expect(result.items.map(x=>x.date)).toEqual(['2034-01-03','2034-01-02','2034-01-01']);expect(result.unavailableRecords).toBe(4);
 expect(JSON.stringify(result)).not.toContain('MUST_NOT_RETURN');expect(result.items[0]).toEqual({date:'2034-01-03',timezone:saved.timezone,generatedAt:saved.generatedAt,targetTime:'06:30',late:false});
 expect(await fs.readFile(path.join(parent,'a'.repeat(64)+'.json'),'utf8')).toBe('private corrupt bytes');expect((await fs.lstat(path.join(parent,hash('2034-01-04',saved.timezone)))).isSymbolicLink()).toBe(true);
}));
test('catalog limits latest results and refuses oversized directory scans without deleting retained files',async()=>isolated(async dir=>{
 for(let i=0;i<60;i++){const date=new Date(Date.UTC(2034,0,1+i)).toISOString().slice(0,10);await publishMorningSnapshot({...saved,date})}
 const result=await listMorningSnapshots(saved.timezone);expect(result.items).toHaveLength(50);expect(result.moreSavedDates).toBe(true);expect(result.items[0].date).toBe('2034-03-01');
 const parent=path.join(dir,'morning-brief-snapshots');for(let i=0;i<69;i++)await fs.writeFile(path.join(parent,createHash('sha256').update('extra-'+i).digest('hex')+'.json'),'preserved');
 await expect(listMorningSnapshots(saved.timezone)).rejects.toMatchObject({status:503});expect(await fs.readdir(parent)).toHaveLength(129);
}));
test('catalog refuses a symlinked directory and invalid timezone',async()=>isolated(async dir=>{
 const outside=await fs.mkdtemp(path.join(os.tmpdir(),'brief-outside-'));try{await fs.symlink(outside,path.join(dir,'morning-brief-snapshots'));await expect(listMorningSnapshots(saved.timezone)).rejects.toMatchObject({status:503});await expect(listMorningSnapshots('../invalid')).rejects.toThrow()}finally{await fs.rm(outside,{recursive:true,force:true})}
}));
test('compiled catalog API is controller-only, exact-query and metadata-only',async({request})=>{
 const route='/api/sync/brief/morning/history';expect((await request.get(route+'?timezone=UTC')).status()).toBe(401);
 const headers={cookie:fixtureCookieHeader('controller')};expect((await request.get(route+'?timezone=UTC',{headers:{cookie:fixtureCookieHeader('display')}})).status()).toBe(403);
 const prior=process.env.GW_SYNC_DATA_DIR;process.env.GW_SYNC_DATA_DIR=process.env.GW_SYNC_TEST_ROOT;try{await publishMorningSnapshot(saved)}finally{if(prior===undefined)delete process.env.GW_SYNC_DATA_DIR;else process.env.GW_SYNC_DATA_DIR=prior}
 const response=await request.get(route,{headers,params:{timezone:saved.timezone}});expect(response.status()).toBe(200);const value=await response.json();expect(value.items.some((x:any)=>x.date===saved.date)).toBe(true);expect(JSON.stringify(value)).not.toContain('MUST_NOT_RETURN');
 for(const query of ['', '?timezone=UTC&timezone=UTC','?timezone=UTC&generate=true','?timezone=Invalid%2FZone'])expect((await request.get(route+query,{headers})).status()).toBe(400);
 expect((await request.post(route,{headers,data:{timezone:'UTC'}})).status()).toBe(405);
});
test('desktop/phone catalog is explicit, selects without a second request and clears stale results',async({page,context},info)=>{
 await fixtureRole(context);let lists=0,reads=0,generations=0;
 await page.route('**/api/sync/brief/morning',r=>{if(r.request().method()==='POST')generations++;return r.fulfill({json:{brief:null}})});
 await page.route('**/api/sync/brief/morning/history?**',r=>{lists++;return r.fulfill({json:{version:1,timezone:saved.timezone,items:[{...saved,text:undefined,sources:undefined}],unavailableRecords:1,moreSavedDates:false}})});
 await page.route('**/api/sync/brief/morning/snapshot?**',r=>{reads++;return r.fulfill({json:{brief:saved,display:{dismissedAt:null}}})});
 const initial=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/sync/brief/morning'&&r.request().method()==='POST');
 await page.goto('/nexus');await initial;await page.getByRole('button',{name:'Daily brief',exact:true}).click();const reader=page.getByRole('region',{name:'Review a saved morning brief',exact:true});await reader.getByLabel('Saved morning brief timezone').fill(saved.timezone);expect(lists).toBe(0);const initialChecks=generations;
 await reader.getByRole('button',{name:'List saved morning brief dates'}).click();const catalog=reader.getByRole('region',{name:'Available saved morning brief dates'});await expect(catalog).toContainText('Some retained records could not be listed');
 await catalog.getByRole('button',{name:'Use saved date '+saved.date}).click();expect(lists).toBe(1);expect(reads).toBe(0);await expect(reader.getByLabel('Saved morning brief date',{exact:true})).toHaveValue(saved.date);
 await reader.getByRole('button',{name:'Open saved morning brief',exact:true}).click();await expect(reader.getByLabel('Saved morning brief text')).toHaveValue(saved.text);expect(generations).toBe(initialChecks);
 for(const button of await reader.getByRole('button').all()){const box=await button.boundingBox();expect(box!.height).toBeGreaterThanOrEqual(44);expect(box!.x).toBeGreaterThanOrEqual(0);expect(box!.x+box!.width).toBeLessThanOrEqual(page.viewportSize()!.width+1)}
 await fs.mkdir('artifacts/morning-catalog',{recursive:true});await reader.screenshot({path:'artifacts/morning-catalog/'+info.project.name+'.png'});
 await reader.getByLabel('Saved morning brief timezone').fill('UTC');await expect(catalog).toHaveCount(0);await expect(reader.getByLabel('Saved morning brief text')).toHaveCount(0);expect(lists).toBe(1);
});
test('catalog aborts delayed reads on selector change and rejects unsupported results',async({page,context})=>{
 await fixtureRole(context);let release!:()=>void;const held=new Promise<void>(r=>release=r);let seen=0;
 await page.route('**/api/sync/brief/morning/history?**',async r=>{seen++;if(seen===1)await held;await r.fulfill({json:{version:1,timezone:saved.timezone,items:[{...saved,date:'2034-02-30'}],unavailableRecords:0,moreSavedDates:false}}).catch(()=>{})});
 await page.goto('/nexus');await page.getByRole('button',{name:'Daily brief',exact:true}).click();const reader=page.getByRole('region',{name:'Review a saved morning brief',exact:true});await reader.getByLabel('Saved morning brief timezone').fill(saved.timezone);
 await reader.getByRole('button',{name:'List saved morning brief dates'}).click();await expect.poll(()=>seen).toBe(1);await reader.getByLabel('Saved morning brief timezone').fill('UTC');release();await expect(reader.getByRole('region',{name:'Available saved morning brief dates'})).toHaveCount(0);
 await reader.getByLabel('Saved morning brief timezone').fill(saved.timezone);await reader.getByRole('button',{name:'List saved morning brief dates'}).click();await expect(reader.getByRole('status')).toContainText('valid calendar date');await expect(reader.getByRole('region',{name:'Available saved morning brief dates'})).toHaveCount(0);
});
