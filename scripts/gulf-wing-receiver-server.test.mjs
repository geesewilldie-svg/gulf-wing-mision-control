import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHmac,randomBytes} from 'node:crypto';
import {createReceiverServer} from './gulf-wing-receiver-server.mjs';
import {readGulfWingInbox} from '../lib/server/gulf-wing-integration.ts';
test('dedicated host validates configuration before opening a listener',()=>{
 assert.throws(()=>createReceiverServer({env:{}}),/Configure/);
 assert.throws(()=>createReceiverServer({env:{GULF_WING_COMPANY_ID:'fixture',GULF_WING_INTEGRATION_KEY:'a'.repeat(64),GW_SYNC_DATA_DIR:'relative'}}),/absolute/);
});
test('health reports an unusable database without creating a fresh one', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'gw-dedicated-health-'));
  const database = path.join(dir, 'gulf-wing-integration.sqlite');
  const server = createReceiverServer({env: {
    GULF_WING_COMPANY_ID: 'fixture-company',
    GULF_WING_INTEGRATION_KEY: randomBytes(32).toString('hex'),
    GW_SYNC_DATA_DIR: dir,
  }});
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${server.address().port}/healthz`;
    assert.equal((await fetch(url)).status, 200);
    assert.equal(existsSync(database), false);

    writeFileSync(database, 'invalid SQLite database');
    const response = await fetch(url);
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {ok: false});
  } finally {
    await new Promise(resolve => server.close(resolve));
    rmSync(dir, {recursive: true, force: true});
  }
});
test('dedicated HTTP inbox exposes no Controller routes and preserves signed idempotent events after restart',async()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'gw-dedicated-inbox-')),key=randomBytes(32).toString('hex');
 const env={GULF_WING_INBOX_READ_KEY:'cd'.repeat(32),GULF_WING_COMPANY_ID:'fixture-company',GULF_WING_INTEGRATION_KEY:key,GW_SYNC_DATA_DIR:dir};let server;
 const start=async()=>{server=createReceiverServer({env});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));return 'http://127.0.0.1:'+server.address().port};
 try{
  let base=await start();assert.equal((await fetch(base+'/healthz')).status,200);
  for(const route of ['/','/api/sync/session','/api/sync/workspace'])assert.equal((await fetch(base+route)).status,404);
  const event={version:1,companyId:env.GULF_WING_COMPANY_ID,eventId:'fixture-event',eventType:'job.approved',jobId:'fixture-job',occurredAt:new Date().toISOString()};
  async function send(extra={}){const body=JSON.stringify(event),stamp=String(Math.floor(Date.now()/1000)),signature=createHmac('sha256',Buffer.from(key,'hex')).update(stamp+'.'+body).digest('hex');return fetch(base+'/api/integrations/gulf-wing/events',{method:'POST',headers:{'Content-Type':'application/json','x-gw-timestamp':stamp,'x-gw-signature':signature,...extra},body});}
  assert.equal((await send({origin:'https://browser.invalid'})).status,403);
  assert.equal((await fetch(base+'/api/integrations/gulf-wing/events',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(event)})).status,401);
  const result=await send();assert.equal(result.status,200);assert.equal((await result.json()).duplicate,false);assert.ok(result.headers.get('x-gw-signature'));
  await new Promise(resolve=>server.close(resolve));server=null;base=await start();
  assert.equal((await fetch(base+'/healthz')).status,200);
  assert.equal((await (await send()).json()).duplicate,true);assert.equal(readGulfWingInbox({env}).length,1);
  assert.equal((await fetch(base+'/api/integrations/gulf-wing/events')).status,405);
  assert.equal((await fetch(base+'/api/integrations/gulf-wing/inbox')).status,405);
  const raw=JSON.stringify({version:1,companyId:env.GULF_WING_COMPANY_ID,nonce:'ef'.repeat(16)}),stamp=String(Math.floor(Date.now()/1000));
  const signed=createHmac('sha256',Buffer.from(env.GULF_WING_INBOX_READ_KEY,'hex')).update(stamp+'.'+raw).digest('hex');
  const read=await fetch(base+'/api/integrations/gulf-wing/inbox',{method:'POST',headers:{'content-type':'application/json','x-gw-timestamp':stamp,'x-gw-signature':signed},body:raw});
  assert.equal(read.status,200);assert.equal((await read.json()).events.length,1);
 }finally{if(server)await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true});}
});

test('a resubmitted turnover keeps all six receipts after restart and delivery retry', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'gw-turnover-history-'));
  const writeKey = randomBytes(32).toString('hex');
  const readKey = randomBytes(32).toString('hex');
  const companyId = 'fixture-cohosting';
  const env = {
    GULF_WING_COMPANY_ID: companyId,
    GULF_WING_INTEGRATION_KEY: writeKey,
    GULF_WING_INBOX_READ_KEY: readKey,
    GW_SYNC_DATA_DIR: dir,
  };
  const statusTrail = [
    'job.assigned', 'job.submitted', 'job.rework',
    'job.assigned', 'job.submitted', 'job.approved',
  ];
  const submittedAt = Date.now();
  const events = statusTrail.map((eventType, index) => ({
    version: 1, companyId, eventId: 'fixture-turnover-' + (index + 1),
    eventType, jobId: 'fixture-turnover', occurredAt: new Date(submittedAt - (statusTrail.length - index) * 1000).toISOString(),
  }));

  let server;
  let base;
  async function start() {
    server = createReceiverServer({env});
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    base = 'http://127.0.0.1:' + server.address().port + '/api/integrations/gulf-wing';
  }
  async function stop() {
    if (!server) return;
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    server = null;
  }
  const sign = (key, stamp, body) =>
    createHmac('sha256', Buffer.from(key, 'hex')).update(stamp + '.' + body).digest('hex');

  async function post(route, payload, key) {
    const body = JSON.stringify(payload);
    const stamp = String(Math.floor(Date.now() / 1000));
    const response = await fetch(base + route, {
      method: 'POST',
      headers: {
        'content-type': 'application/json', 'x-gw-timestamp': stamp,
        'x-gw-signature': sign(key, stamp, body),
      },
      body,
    });
    assert.equal(response.status, 200);
    const reply = await response.text();
    const replyStamp = response.headers.get('x-gw-timestamp');
    assert.match(replyStamp, /^\d+$/);
    assert.equal(response.headers.get('x-gw-signature'), sign(key, replyStamp, reply));
    return JSON.parse(reply);
  }

  try {
    await start();
    for (const event of events) {
      assert.deepEqual(await post('/events', event, writeKey), {
        version: 1, companyId, eventId: event.eventId, accepted: true, duplicate: false,
      });
    }

    await stop();
    await start();
    for (const event of [events[5], events[1]]) {
      assert.deepEqual(await post('/events', event, writeKey), {
        version: 1, companyId, eventId: event.eventId, accepted: true, duplicate: true,
      });
    }

    const snapshot = await post('/inbox', {
      version: 1, companyId, nonce: randomBytes(16).toString('hex'),
    }, readKey);
    assert.equal(snapshot.events.length, events.length);
    const history = [...snapshot.events].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
    for (const [index, {receivedAt, ...event}] of history.entries()) {
      assert.ok(Number.isFinite(Date.parse(receivedAt)));
      assert.deepEqual(event, events[index]);
    }
  } finally {
    try { await stop(); }
    finally { rmSync(dir, {recursive: true, force: true}); }
  }
});
