import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Operations } from "../../lib/operations/store.mjs";
import {
  SUBAGENT_LIMITS, createSubagent, effectiveAgent, agentPolicyView,
  delegateSubagentForJob, queueSubagentForJob, pauseSubagent, retireSubagent,
} from "../../lib/operations/subagents.mjs";

const company = "gulf-wing-cohosting";
const actor = "fixture-controller";
process.env.NEXUS_OPERATIONS_ENV = "test";

function setup(t) {
  const s = new Operations(mkdtempSync(path.join(tmpdir(), "nexus-subagents-")));
  t.after(() => s.close());
  return s;
}
function create(s, parentId, taskKey, name = "Research specialist", tenant = company) {
  return s.tx(() => createSubagent(s, tenant, { parentId, taskKey, name }, actor));
}
function mode(s, id, m, paused = false) {
  s.command(company, { op:"agent.save", id, mode:m, paused }, actor);
}
function currentJob(s, parent, dedupe = "fixture-parent", action = "summary", payload = {}) {
  const j = s.tx(() => s.enqueue(company, parent, action, payload, dedupe, actor));
  if (j.state === "approval") {
    const a = s.snapshot(company).approvals.find(a => a.job === j.id);
    assert.ok(a);
    s.tx(() => s.decide(company, a.id, true, actor));
  }
  return s.claim("fixture-worker");
}

test("agent-assigned names are readable display labels, not identity or permission", t => {
  const s = setup(t);
  const a = create(s, "director", "prospects", "  Compass\nScout  ");
  const b = create(s, "director", "followups", "Compass Scout");
  assert.equal(a.name, "Compass Scout");
  assert.equal(b.name, "Compass Scout");
  assert.notEqual(a.id, b.id);
  assert.equal(create(s, "director", "prospects", "Compass Scout").id, a.id);
  assert.throws(() => create(s, "director", "prospects", "Different task"), /different/);
  assert.throws(() => create(s, "director", "long", "a".repeat(101)), /Invalid text/);
  assert.throws(() => create(s, "director", "spoof", "Com\u202epass"), /readable/);
  assert.match(a.id, /^sub-[a-f0-9]{40}$/);
  assert.equal(a.capability, "summary");
  assert.equal(a.budget, 0);
  assert.equal(a.mode, "supervised");
});

test("company scope and exact parent's capability, division, and cost cannot be overridden", t => {
  const s = setup(t);
  const a = create(s, "client-acquisition", "local-prospects");
  assert.equal(a.parentId, "client-acquisition");
  assert.equal(a.rootId, "client-acquisition");
  assert.equal(a.capability, "summary");
  assert.equal(a.division, "Sales & Client Acquisition");
  s.tx(() => s.createTenant("other-company", "Other company", actor));
  assert.equal(effectiveAgent(s, "other-company", a.id), null);
  assert.throws(() => create(s, a.id, "foreign", "Wrong company", "other-company"), /not found/);
  const other = create(s, "client-acquisition", "local-prospects", "Research specialist", "other-company");
  assert.notEqual(a.id, other.id);
  for (const override of [{capability:"desktop"}, {mode:"autonomous"}, {tenant:"other-company"}, {budget:1}])
    assert.throws(() => s.tx(() => createSubagent(s, company,
      {parentId:"director",taskKey:"elevate",name:"Elevate",...override},actor)), /new permissions/);
  assert.throws(() => create(s, "desktop", "external", "Desktop helper"), /not authorized/);
});

test("root mode and parent pauses dynamically propagate through the descendant chain", t => {
  const s = setup(t);
  const a = create(s, "director", "a");
  const b = create(s, a.id, "b");
  assert.equal(effectiveAgent(s, company, b.id).mode, "supervised");
  mode(s, "director", "autonomous");
  assert.equal(effectiveAgent(s, company, b.id).mode, "autonomous");
  mode(s, "director", "approval-required", true);
  assert.equal(effectiveAgent(s, company, b.id).paused, true);
  assert.equal(effectiveAgent(s, company, b.id).mode, "approval-required");
  assert.throws(() => create(s, b.id, "c"), /paused/);
  mode(s, "director", "autonomous");
  s.tx(() => pauseSubagent(s, company, {id:a.id,paused:true},actor));
  assert.equal(effectiveAgent(s, company, b.id).paused, true);
  s.tx(() => pauseSubagent(s, company, {id:b.id,paused:false},actor));
  assert.equal(effectiveAgent(s, company, b.id).paused, true);
  s.tx(() => pauseSubagent(s, company, {id:a.id,paused:false},actor));
  assert.equal(agentPolicyView(s, company).find(x => x.id === b.id).paused, false);
  s.tx(() => s.stop(company, false, true, actor));
  assert.throws(() => create(s, "director", "stopped"), /paused/);
  s.tx(() => s.stop(company, false, false, actor));
  s.tx(() => s.stop(company, true, true, actor));
  assert.throws(() => create(s, "director", "stopped"), /paused/);
});

test("bounded children, depth and retirement prevent runaway delegation", t => {
  const s = setup(t);
  const a = create(s, "director", "first");
  for (let n=1; n<SUBAGENT_LIMITS.perParent; n++) create(s, "director", "other-"+n);
  assert.throws(() => create(s, "director", "too-many"), /limit/);
  const b = create(s, a.id, "second");
  const c = create(s, b.id, "third");
  assert.equal(c.depth, SUBAGENT_LIMITS.depth);
  assert.throws(() => create(s, c.id, "too-deep"), /depth/);
  const retired = s.tx(() => retireSubagent(s, company, {id:a.id},actor));
  assert.deepEqual(new Set(retired), new Set([a.id,b.id,c.id]));
  assert.equal(effectiveAgent(s, company, c.id).retired, true);
  assert.equal(effectiveAgent(s, company, c.id).paused, true);
  assert.throws(() => create(s, "director", "first"), /Retired/);
  assert.ok(create(s, "director", "replacement"));
});

test("leased workers can create and queue owned children, but parent approval does not transfer", t => {
  const s = setup(t);
  const j = currentJob(s, "director");
  assert.equal(j.state, "running");
  assert.throws(() => delegateSubagentForJob(s, {...j,lease:"forged"}, {taskKey:"x",name:"X"}), /no longer current/);
  assert.throws(() => delegateSubagentForJob(s,j,{taskKey:"x",name:"X",parentId:"social"}), /permissions/);
  const child = delegateSubagentForJob(s,j,{taskKey:"delegated",name:"Delegated specialist"});
  assert.equal(child.parentId,j.agent);
  const foreign = create(s,"social","other");
  assert.throws(() => queueSubagentForJob(s,j,{childId:foreign.id,payload:{},dedupe:"owned"}), /directly owned/);
  const job = queueSubagentForJob(s,j,{childId:child.id,payload:{},dedupe:"owned"});
  assert.equal(job.agent,child.id);
  assert.equal(job.state,"approval");
  assert.equal(queueSubagentForJob(s,j,{childId:child.id,payload:{},dedupe:"owned"}).id,job.id);
  const approval = s.snapshot(company).approvals.find(a => a.job === job.id);
  assert.equal(approval.state,"pending");
  assert.equal(s.job(company,j.id).state,"running");
  mode(s,"director","supervised",true);
  assert.throws(() => delegateSubagentForJob(s,j,{taskKey:"blocked",name:"Blocked"}), /paused|policy|approved/i);
});

test("lease expiry and invalid ancestry fail closed", t => {
  const s = setup(t);
  mode(s,"director","autonomous");
  const j = currentJob(s,"director");
  s.db.prepare("UPDATE jobs SET lease_until=? WHERE tenant=? AND id=?")
    .run(Date.now()-1,company,j.id);
  assert.throws(() => delegateSubagentForJob(s,j,{taskKey:"expired",name:"Expired"}), /no longer current/);
  const a = create(s,"director","a");
  s.tx(() => s.put(company,"agent",a.id,{...s.get(company,"agent",a.id),parentId:"missing"}));
  assert.throws(() => effectiveAgent(s,company,a.id),/ancestry/);
});

test("authenticated commands and the real job policy enforce inherited authority", t => {
  const s = setup(t);
  const snapshot = s.command(company,{op:"subagent.create",parentId:"director",taskKey:"integrated",
    name:"Independent display name"},actor);
  const child = snapshot.agents.find(a=>a.taskKey==="integrated");
  assert.equal(child.name,"Independent display name");
  assert.equal(s.policy(company,child.id,"summary",{}).state,"approval");
  assert.throws(()=>s.policy(company,child.id,"research",{}),/capability/);
  assert.throws(()=>s.command(company,{op:"agent.save",id:child.id,mode:"autonomous",paused:false},actor),
    /settings/);
  mode(s,"director","autonomous");
  assert.equal(s.policy(company,child.id,"summary",{}).state,"queued");
  const job = s.tx(()=>s.enqueue(company,child.id,"summary",{},"child-autonomous",actor));
  // Policy changes while a queued child exists must prevent it from running.
  mode(s,"director","autonomous",true);
  assert.equal(s.policy(company,child.id,"summary",{}).state,"blocked");
  assert.equal(s.claim("fixture-worker"),null);
  assert.equal(s.job(company,job.id).state,"blocked");
  mode(s,"director","autonomous");
  s.command(company,{op:"subagent.pause",id:child.id,paused:true},actor);
  assert.equal(s.policy(company,child.id,"summary",{}).state,"blocked");
  s.command(company,{op:"subagent.pause",id:child.id,paused:false},actor);
  assert.equal(s.policy(company,child.id,"summary",{}).state,"queued");
  s.command(company,{op:"subagent.retire",id:child.id},actor);
  assert.equal(s.policy(company,child.id,"summary",{}).state,"blocked");
});
