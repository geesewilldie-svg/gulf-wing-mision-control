import { OpsError, hash, id, text } from "./csv.mjs";

export const SUBAGENT_LIMITS = Object.freeze({
  perParent: 4,
  company: 64,
  retained: 128,
  depth: 3,
});

const modes = new Set(["autonomous", "supervised", "approval-required"]);
const fail = (status, message) => { throw new OpsError(status, message); };
const iso = () => new Date().toISOString();

function onlyFields(p, fields) {
  if (!p || typeof p !== "object" || Array.isArray(p))
    fail(400, "Sub-agent instructions must be a structured object.");
  if (Object.keys(p).some((key) => !fields.includes(key)))
    fail(403, "Sub-agents cannot request new permissions, scope, modes, or budget.");
}

// Resolve the active chain from the database; do not trust a stale child copy
// of the parent's authority. The company record remains the sole scope.
export function effectiveAgent(store, tenant, agentId) {
  store.tenant(tenant);
  const first = store.get(tenant, "agent", id(agentId));
  if (!first) return null;
  const visited = new Set();
  let current = first, depth = 0, paused = false, retired = false;
  while (true) {
    if (!current || visited.has(current.id) || depth > SUBAGENT_LIMITS.depth)
      fail(403, "Invalid sub-agent ancestry; work is blocked.");
    visited.add(current.id);
    if (current.capability !== first.capability || current.division !== first.division)
      fail(403, "Sub-agent authority does not match its parent.");
    paused ||= current.paused === true;
    retired ||= current.retired === true;
    if (!current.parentId) break;
    current = store.get(tenant, "agent", current.parentId);
    depth++;
  }
  if (!modes.has(current.mode)) fail(403, "Parent execution mode is invalid.");
  return {
    ...first,
    mode: current.mode,
    paused: paused || retired,
    retired,
    rootId: current.id,
    depth,
    budget: 0,
  };
}

export function agentPolicyView(store, tenant) {
  return store.list(tenant, "agent").map(a => effectiveAgent(store, tenant, a.id));
}

// Called within the store's authenticated command transaction, or through
// delegateSubagentForJob, which opens its own transaction.
export function createSubagent(store, tenant, p, actor) {
  onlyFields(p, ["op", "parentId", "taskKey", "name"]);
  store.assertRunning(tenant);
  const parentId = id(p.parentId);
  const parent = effectiveAgent(store, tenant, parentId);
  if (!parent) fail(404, "Parent agent not found in this company.");
  if (parent.paused || parent.retired) fail(409, "Parent agent is paused or retired.");
  const profile = store.tenant(tenant);
  if (!profile.allowedActions.includes(parent.capability) || profile.budget !== 0)
    fail(403, "The parent capability is not authorized for zero-cost work.");
  if (parent.depth >= SUBAGENT_LIMITS.depth) fail(409, "Maximum sub-agent depth reached.");
  const key = id(p.taskKey);
  const name = text(text(p.name, 100).replace(/\s+/gu, " ").normalize("NFC"), 100);
  if (/[\p{Cc}\p{Cf}]/u.test(name))
    fail(400, "Choose a readable, single-line sub-agent display name.");
  const childId = "sub-" + hash([tenant, parentId, key]).slice(0, 40);
  const old = store.get(tenant, "agent", childId);
  if (old) {
    if (old.parentId !== parentId || old.taskKey !== key || old.name !== name)
      fail(409, "Task identity already identifies different sub-agent work.");
    if (old.retired) fail(409, "Retired task identity cannot be reactivated.");
    return effectiveAgent(store, tenant, childId);
  }
  const subs = store.list(tenant, "agent").filter(a => a.parentId);
  const active = subs.filter(a => !a.retired);
  if (active.filter(a => a.parentId === parentId).length >= SUBAGENT_LIMITS.perParent ||
      active.length >= SUBAGENT_LIMITS.company || subs.length >= SUBAGENT_LIMITS.retained)
    fail(409, "Company or parent sub-agent limit reached.");
  store.put(tenant, "agent", childId, {
    id: childId,
    name,
    parentId,
    taskKey: key,
    division: parent.division,
    capability: parent.capability,
    // A current display copy only. effectiveAgent() always resolves authority
    // from the root and ancestor pauses at queue, approval, and execution time.
    mode: parent.mode,
    paused: false,
    retired: false,
    createdAt: iso(),
    budget: 0,
  });
  store.audit(tenant, actor, "subagent.created", childId);
  return effectiveAgent(store, tenant, childId);
}

function currentParentJob(store, job) {
  if (!job || typeof job !== "object" || !job.lease)
    fail(403, "An active parent worker lease is required.");
  const current = store.job(job.tenant, job.id);
  if (current.state !== "running" || current.lease !== job.lease ||
      current.agent !== job.agent || current.lease_until <= Date.now())
    fail(403, "Parent worker lease is no longer current.");
  store.assertRunning(current.tenant);
  store.assertJobPolicy(current);
  const parent = effectiveAgent(store, current.tenant, current.agent);
  if (!parent || parent.paused || parent.capability !== current.action)
    fail(403, "Parent agent cannot delegate this capability.");
  return current;
}

// Worker-only helper. Do not expose the job lease to a model or public endpoint.
// The worker may create a logical sub-agent, but no external account, model
// subscription, campaign authorization, or independent spend is granted.
export function delegateSubagentForJob(store, job, p) {
  onlyFields(p, ["taskKey", "name"]);
  return store.tx(() => {
    const current = currentParentJob(store, job);
    return createSubagent(store, current.tenant,
      { parentId: current.agent, taskKey: p.taskKey, name: p.name },
      "worker:" + current.agent);
  });
}

// Worker-only helper with a separate ordinary job. A parent's approval never
// approves the child's job; store.enqueue creates any required exact approval.
export function queueSubagentForJob(store, job, p) {
  onlyFields(p, ["childId", "payload", "dedupe"]);
  return store.tx(() => {
    const current = currentParentJob(store, job);
    const child = effectiveAgent(store, current.tenant, id(p.childId));
    if (!child || child.parentId !== current.agent || child.paused ||
        child.capability !== current.action)
      fail(403, "Only an active, directly owned sub-agent may receive work.");
    const dedupe = "subagent:" + hash([current.id, child.id, text(p.dedupe, 100)]);
    return store.enqueue(current.tenant, child.id, child.capability,
      p.payload ?? {}, dedupe, "worker:" + current.agent);
  });
}

function invalidatePolicy(store, tenant) {
  const p = store.tenant(tenant);
  store.put(tenant, "tenant", "profile", { ...p, revision: p.revision + 1 });
}

// Both control operations are intended for the authenticated controller command
// transaction, not autonomous execution. Retirement preserves history.
export function pauseSubagent(store, tenant, p, actor) {
  onlyFields(p, ["op", "id", "paused"]);
  const child = store.get(tenant, "agent", id(p.id));
  if (!child?.parentId || child.retired || typeof p.paused !== "boolean")
    fail(400, "Choose an active sub-agent and pause state.");
  store.put(tenant, "agent", child.id, { ...child, paused: p.paused });
  invalidatePolicy(store, tenant);
  store.audit(tenant, actor, "subagent.paused", child.id);
  return effectiveAgent(store, tenant, child.id);
}

export function retireSubagent(store, tenant, p, actor) {
  onlyFields(p, ["op", "id"]);
  const child = store.get(tenant, "agent", id(p.id));
  if (!child?.parentId) fail(400, "Choose a sub-agent to retire.");
  const retired = new Set([child.id]);
  const agents = store.list(tenant, "agent");
  let changed = true;
  while (changed) {
    changed = false;
    for (const a of agents)
      if (retired.has(a.parentId) && !retired.has(a.id)) {
        retired.add(a.id); changed = true;
      }
  }
  for (const a of agents)
    if (retired.has(a.id) && !a.retired) {
      store.put(tenant, "agent", a.id, { ...a, paused: true, retired: true, retiredAt: iso() });
      const schedule = store.get(tenant, "schedule", a.id);
      if (schedule) store.put(tenant, "schedule", a.id, { ...schedule, enabled: false });
      store.audit(tenant, actor, "subagent.retired", a.id);
    }
  invalidatePolicy(store, tenant);
  return [...retired];
}
