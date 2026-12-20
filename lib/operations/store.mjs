import { DatabaseSync } from "node:sqlite";
import { financeAgent,financeCycle,recordFinance,prepareFinance } from "./quantum-finance.mjs";
import { executiveAgent, executiveCycle, prepareExecutive } from "./quantum-executive.mjs";
import { prepareBusinessContext } from "./quantum-business.mjs";
import { runQuantum, recordQuantumFeedback, quantumView } from "./quantum-operations.mjs";
import { quantumCoordinator, startQuantumReview, reviewPayload, assertQuantumQueue, quantumJobBlock, executeQuantumReview, synthesizeQuantumReview } from "./quantum-coordination.mjs";
import { mkdirSync, existsSync, lstatSync, chmodSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { saveCampaign, activeCampaign } from "./acquisition-autonomy.mjs";
import { successAgent,successCycle,successView,recordSuccessEvent,completeSuccessTask } from "./client-success.mjs";
import { complianceAgent,complianceCycle,complianceView,saveGroupRule,saveComplianceDraft,recordHistory,importTracker } from "./campaign-compliance.mjs";
import { performanceAgent,performanceCycle,performanceView,recordPerformance } from "./performance-analyst.mjs";
import { managerAgent,managerCycle,managerView,saveManagerPlan,queueManagerHandoff } from "./campaign-manager.mjs";
import { contentAgent,contentCycle,contentView,saveContentBrief,stageContentProposal } from "./content-marketing.mjs";
import { groupResearchAgent,groupResearchCycle,groupResearchView,saveResearchBrief,recordGroupObservation } from "./group-research.mjs";
import {
  effectiveAgent, agentPolicyView, createSubagent, pauseSubagent, retireSubagent,
} from "./subagents.mjs";
import {
  acquisitionAgent, acquisitionNode, acquisitionCycle, observeProspects,
  recordReceipt, tailoredInitial, recordReply, stopAcquisition, approveFollowUp,
} from "./client-acquisition.mjs";
import {
  agents,
  channels,
  actions,
  weights,
  scoreLead,
  priority,
} from "./catalog.mjs";
import {
  OpsError,
  text,
  id,
  email,
  hash,
  normalize,
  date,
  parseCSV,
} from "./csv.mjs";
const now = () => Date.now();
const stamp = () => new Date().toISOString();
const fail = (s, m) => {
  throw new OpsError(s, m);
};
const sensitive =
  /-----BEGIN .*PRIVATE KEY|\b(?:sk-[A-Za-z0-9]{20,}|gh[pousr]_[A-Za-z0-9]{20,})/;
function safe(v) {
  if (sensitive.test(JSON.stringify(v)))
    fail(
      400,
      "Use the credential vault; secret-like values cannot enter operating records.",
    );
  return v;
}
const decode = (r) => (r ? JSON.parse(r.data) : null);
export class Operations {
  constructor(
    root = process.env.GW_SYNC_DATA_DIR ||
      path.join(process.cwd(), ".gulf-wing"),
  ) {
    const environment = process.env.NEXUS_OPERATIONS_ENV || "test";
    if (!["test", "staging", "production"].includes(environment))
      fail(503, "Invalid operations environment.");
    this.environment = environment;
    this.ventureSourceRoot = path.resolve(root);
    root = path.join(root, "operations", environment);
    mkdirSync(root, { recursive: true, mode: 0o700 });
    this.root = root;
    const target = path.join(root, "operations.sqlite");
    if (
      existsSync(target) &&
      (!lstatSync(target).isFile() || lstatSync(target).isSymbolicLink())
    )
      fail(503, "Operations database must be a regular private file.");
    this.db = new DatabaseSync(target);
    if (process.platform !== "win32") chmodSync(target, 0o600);
    this.db.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;");
    // Initial WAL negotiation can return SQLITE_BUSY immediately on concurrent
    // Windows first-start despite busy_timeout. Retry only that bounded step.
    for (let attempt = 0; ; attempt++) {
      try {
        this.db.exec("PRAGMA journal_mode=WAL;");
        break;
      } catch (e) {
        if (e?.errcode !== 5 || attempt >= 9) { this.db.close(); throw e; }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
      }
    }
    const version = this.db.prepare("PRAGMA user_version").get().user_version;
    if (version > 1) {
      this.db.close();
      fail(503, "Operations database is newer than this application.");
    }
    if (!version) {
      this.db
        .prepare("VACUUM INTO ?")
        .run(
          path.join(root, "operations-before-v1-" + randomUUID() + ".sqlite"),
        );
      this.tx(() => {
        const current = this.db
          .prepare("PRAGMA user_version")
          .get().user_version;
        if (current > 1)
          fail(503, "Operations database is newer than this application.");
        if (current === 0)
          this.db.exec(`
   CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
   INSERT INTO settings VALUES('emergency','false');
   CREATE TABLE records(tenant TEXT NOT NULL,kind TEXT NOT NULL,id TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(tenant,kind,id));
   CREATE TABLE jobs(tenant TEXT NOT NULL,id TEXT NOT NULL,agent TEXT NOT NULL,action TEXT NOT NULL,payload TEXT NOT NULL,dedupe TEXT NOT NULL,state TEXT NOT NULL,reason TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,available INTEGER NOT NULL,lease TEXT,lease_until INTEGER,created TEXT NOT NULL,updated TEXT NOT NULL,result TEXT NOT NULL DEFAULT '{}',PRIMARY KEY(tenant,id),UNIQUE(tenant,dedupe));
   CREATE TABLE approvals(tenant TEXT NOT NULL,id TEXT NOT NULL,job TEXT NOT NULL,digest TEXT NOT NULL,state TEXT NOT NULL,expires INTEGER NOT NULL,actor TEXT NOT NULL,PRIMARY KEY(tenant,id));
   CREATE TABLE audit(seq INTEGER PRIMARY KEY AUTOINCREMENT,tenant TEXT NOT NULL,actor TEXT NOT NULL,type TEXT NOT NULL,ref TEXT NOT NULL,at TEXT NOT NULL);
   CREATE TABLE intake(tenant TEXT NOT NULL,event TEXT NOT NULL,digest TEXT NOT NULL,lead TEXT NOT NULL,PRIMARY KEY(tenant,event));
   CREATE TABLE workers(id TEXT PRIMARY KEY,at INTEGER NOT NULL);
   PRAGMA user_version=1;`);
      });
    }
    this.tx(() => {
      if (!this.get("gulf-wing-cohosting", "tenant", "profile"))
        this.createTenant(
          "gulf-wing-cohosting",
          "Gulf Wing Cohosting",
          "system",
        );
      // Backfill new workers without changing existing tenant policies or records.
      for (const p of this.tenants()) {
        for(const [agent,name,division,capability] of [acquisitionAgent,successAgent,complianceAgent,performanceAgent,managerAgent,groupResearchAgent,contentAgent,quantumCoordinator,executiveAgent,financeAgent]) {
          if (!this.get(p.id,"agent",agent)) this.put(p.id,"agent",agent,{id:agent,name,division,capability,mode:"supervised",paused:false});
        }
      }
    });
  }
  close() {
    this.db.close();
  }
  tx(fn) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      this.db.exec("COMMIT");
      return result;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  get(t, k, i) {
    return decode(
      this.db
        .prepare("SELECT data FROM records WHERE tenant=? AND kind=? AND id=?")
        .get(t, k, i),
    );
  }
  list(t, k) {
    return this.db
      .prepare("SELECT data FROM records WHERE tenant=? AND kind=? ORDER BY id")
      .all(t, k)
      .map(decode);
  }
  put(t, k, i, v) {
    safe(v);
    this.db
      .prepare(
        "INSERT INTO records VALUES(?,?,?,?) ON CONFLICT(tenant,kind,id) DO UPDATE SET data=excluded.data",
      )
      .run(t, k, i, JSON.stringify(v));
    return v;
  }
  audit(t, actor, type, ref) {
    this.db
      .prepare("INSERT INTO audit(tenant,actor,type,ref,at) VALUES(?,?,?,?,?)")
      .run(t, text(actor, 100), type, ref, stamp());
  }
  tenant(t) {
    id(t);
    const v = this.get(t, "tenant", "profile");
    if (!v) fail(404, "Company not found.");
    return v;
  }
  createTenant(t, name, actor) {
    id(t);
    if (this.get(t, "tenant", "profile")) fail(409, "Company already exists.");
    this.put(t, "tenant", "profile", {
      id: t,
      name: text(name, 160),
      revision: 0,
      paused: false,
      environment: this.environment,
      mailbox: "",
      website: "",
      facts: "",
      territory: "",
      services: "",
      domains: [],
      allowedActions: [
        "summary",
        "research",
        "score",
        "draft",
        "import",
        "account",
        "handoff",
      ],
      budget: 0,
      weights,
    });
    for (const [a, n, d, c] of agents)
      this.put(t, "agent", a, {
        id: a,
        name: n,
        division: d,
        capability: c,
        mode: "supervised",
        paused: false,
      });
    for (const [c, n, s, r] of channels)
      this.put(t, "channel", c, { id: c, name: n, status: s, reason: r });
    this.audit(t, actor, "tenant.created", t);
  }
  globalStop() {
    return (
      this.db.prepare("SELECT value FROM settings WHERE key='emergency'").get()
        .value === "true"
    );
  }
  assertRunning(t) {
    if (this.globalStop() || this.tenant(t).paused)
      fail(409, "Operations are paused.");
  }
  setProfile(t, p, actor) {
    const old = this.tenant(t);
    if (p.revision !== old.revision)
      fail(409, "Company settings changed; reload before saving.");
    if (p.environment !== this.environment)
      fail(
        400,
        "Environment is fixed by NEXUS_OPERATIONS_ENV and isolated on disk; restart in the intended environment.",
      );
    if (p.budget !== 0)
      fail(403, "New discretionary spending is fixed at zero.");
    if (
      !Array.isArray(p.domains) ||
      p.domains.length > 20 ||
      p.domains.some(
        (d) =>
          typeof d !== "string" ||
          !/^([a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(d),
      )
    )
      fail(400, "Use exact domain hostnames without wildcards.");
    if (
      !Array.isArray(p.allowedActions) ||
      p.allowedActions.some((a) => !actions.includes(a))
    )
      fail(400, "Unknown allowed action.");
    const w = p.weights ?? weights;
    if (
      Object.keys(w).sort().join() !== Object.keys(weights).sort().join() ||
      Object.values(w).some((v) => !Number.isInteger(v) || v < 0) ||
      Object.values(w).reduce((a, b) => a + b, 0) !== 100
    )
      fail(400, "Scoring weights must total 100.");
    const next = {
      ...old,
      name: text(p.name, 160),
      mailbox: email(p.mailbox),
      website: text(p.website ?? "", 300, true),
      facts: text(p.facts ?? "", 2000, true),
      territory: text(p.territory ?? "", 1000, true),
      services: text(p.services ?? "", 1000, true),
      environment: p.environment,
      domains: [...new Set(p.domains)],
      allowedActions: [...new Set(p.allowedActions)],
      weights: w,
      revision: old.revision + 1,
    };
    this.put(t, "tenant", "profile", next);
    if (hash(old.weights) !== hash(next.weights))
      for (const lead of this.list(t, "lead")) {
        const score = scoreLead(lead.facts, next.weights);
        this.put(t, "lead", lead.id, {
          ...lead,
          score,
          priority: priority(score),
          revision: lead.revision + 1,
          updatedAt: stamp(),
        });
      }
    this.audit(t, actor, "policy.updated", String(next.revision));
    return next;
  }
  stop(t, global, paused, actor) {
    if (typeof paused !== "boolean") fail(400, "Choose a pause state.");
    if (global)
      this.db
        .prepare("UPDATE settings SET value=? WHERE key='emergency'")
        .run(JSON.stringify(paused));
    else {
      const p = this.tenant(t);
      this.put(t, "tenant", "profile", {
        ...p,
        paused,
        revision: p.revision + 1,
      });
    }
    if (paused) {
      const clause = global ? "" : " AND tenant=?";
      const args = global ? [] : [t];
      const revoked = this.db
        .prepare(
          "UPDATE approvals SET state='revoked',actor=? WHERE state IN ('pending','approved') AND EXISTS (SELECT 1 FROM jobs WHERE jobs.tenant=approvals.tenant AND jobs.id=approvals.job AND jobs.state IN ('approval','queued','running'))" +
            clause,
        )
        .run(actor, ...args);
      if (revoked.changes)
        this.audit(t, actor, "approvals.revoked", String(revoked.changes));
      this.db
        .prepare(
          "UPDATE jobs SET state='blocked',reason='Stopped by operator',lease=NULL,lease_until=NULL,updated=? WHERE state IN ('approval','queued','running')" +
            clause,
        )
        .run(stamp(), ...args);
      for (const tenant of global ? this.tenants() : [this.tenant(t)]) {
        for (const s of this.list(tenant.id, "desktop-session"))
          this.put(tenant.id, "desktop-session", s.id, { ...s, revoked: true });
      }
    }
    this.audit(
      t,
      actor,
      global ? "global.stop" : "tenant.pause",
      String(paused),
    );
  }
  tenants() {
    return this.db
      .prepare("SELECT data FROM records WHERE kind='tenant'")
      .all()
      .map(decode);
  }
  job(t, j) {
    const r = this.db
      .prepare("SELECT * FROM jobs WHERE tenant=? AND id=?")
      .get(t, id(j));
    if (!r) fail(404, "Job not found.");
    return {
      ...r,
      payload: JSON.parse(r.payload),
      result: JSON.parse(r.result),
    };
  }
  policy(t, agent, action, payload) {
    const p = this.tenant(t);
    const a = effectiveAgent(this, t, agent);
    if (!a || a.capability !== action)
      fail(403, "Agent capability does not permit this action.");
    if (a.paused || p.paused || this.globalStop())
      return { state: "blocked", reason: "Operations are paused." };
    if (!p.allowedActions.includes(action))
      return { state: "blocked", reason: "Action is not allowlisted." };
    const quantumBlock=quantumJobBlock(this,t,a,action,payload);
    if(quantumBlock)return {state:"blocked",reason:quantumBlock};
    if (action === "desktop")
      return {
        state: "approval",
        reason:
          "Approve this exact browser command; local companion permission is also required.",
      };
    if (action === "account")
      return {
        state: "queued",
        reason:
          "Free eligibility evaluation only; registration requires a permitted connector and verified facts.",
      };
    if (a.mode !== "autonomous")
      return {
        state: "approval",
        reason: "Operator review required by agent mode.",
      };
    return { state: "queued", reason: "Allowlisted internal operation." };
  }
  validatePayload(action, p) {
    if (!p || typeof p !== "object" || Array.isArray(p))
      fail(400, "Invalid job input.");
    safe(p);
    if (JSON.stringify(p).length > 1000000) fail(413, "Job input too large.");
    switch (action) {
      case "import":
        return {
          csv: text(p.csv, 1000000),
          source: text(p.source, 160),
          cutoff: date(p.cutoff),
        };
      case "score":
      case "draft":
      case "handoff":
        return { leadId: id(p.leadId) };
      case "research":
        return Object.hasOwn(p,"quantumReviewId")?reviewPayload(p):{ channel: id(p.channel) };
      case "summary":
        return {};
      case "account":
        return { platform: id(p.platform) };
      case "desktop": {
        const command = p.command;
        if (
          !command ||
          !["navigate", "click", "fill", "press"].includes(command.type)
        )
          fail(400, "Unsupported browser command.");
        const out = {
          type: command.type,
          url: text(command.url, 1000),
          label: text(command.label ?? "", 120, true),
          value: text(command.value ?? "", 2000, true),
        };
        if (out.type !== "navigate" && !out.label)
          fail(400, "Choose an accessible control label.");
        if (
          out.type === "press" &&
          !["Tab", "ArrowDown", "ArrowUp", "Escape"].includes(out.value)
        )
          fail(403, "This key is not allowlisted.");
        return { session: id(p.session), command: out };
      }
      default:
        fail(400, "Unsupported action.");
    }
  }
  enqueue(t, agent, action, payload, dedupe, actor) {
    this.tenant(t);
    const p = this.validatePayload(action, payload);
    id(agent);
    text(dedupe, 160);
    assertQuantumQueue(this,t,agent,action,p,dedupe);
    const existing = this.db
      .prepare("SELECT id FROM jobs WHERE tenant=? AND dedupe=?")
      .get(t, dedupe);
    if (existing) {
      const old = this.job(t, existing.id);
      if (
        old.agent !== agent ||
        old.action !== action ||
        hash(old.payload) !== hash(p)
      )
        fail(409, "Idempotency key already identifies different work.");
      return old;
    }
    const decision = this.policy(t, agent, action, p);
    const j = randomUUID();
    this.db
      .prepare(
        "INSERT INTO jobs(tenant,id,agent,action,payload,dedupe,state,reason,available,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
      )
      .run(
        t,
        j,
        agent,
        action,
        JSON.stringify(p),
        dedupe,
        decision.state,
        decision.reason,
        now(),
        stamp(),
        stamp(),
      );
    if (decision.state === "approval")
      this.db
        .prepare("INSERT INTO approvals VALUES(?,?,?,?,?,?,?)")
        .run(
          t,
          randomUUID(),
          j,
          hash({ agent, action, p, revision: this.tenant(t).revision }),
          "pending",
          now() + 30 * 60000,
          "",
        );
    this.audit(t, actor, "job.created", j);
    return this.job(t, j);
  }
  decide(t, approval, allow, actor) {
    const a = this.db
      .prepare("SELECT * FROM approvals WHERE tenant=? AND id=?")
      .get(t, id(approval));
    if (!a || a.state !== "pending" || a.expires < now())
      fail(409, "Approval expired or already resolved.");
    const j = this.job(t, a.job);
    if (
      j.state !== "approval" ||
      a.digest !==
        hash({
          agent: j.agent,
          action: j.action,
          p: j.payload,
          revision: this.tenant(t).revision,
        })
    )
      fail(409, "Work or policy changed; create a fresh request.");
    this.assertRunning(t);
    const decision = this.policy(t, j.agent, j.action, j.payload);
    if (decision.state === "blocked") fail(403, decision.reason);
    this.db
      .prepare("UPDATE approvals SET state=?,actor=? WHERE tenant=? AND id=?")
      .run(allow ? "approved" : "denied", actor, t, a.id);
    this.db
      .prepare(
        "UPDATE jobs SET state=?,reason=?,updated=? WHERE tenant=? AND id=?",
      )
      .run(
        allow ? "queued" : "blocked",
        allow ? "Exact operation approved" : "Denied by operator",
        stamp(),
        t,
        j.id,
      );
    this.audit(t, actor, "approval." + (allow ? "approved" : "denied"), a.id);
  }
  heartbeat(worker) {
    id(worker);
    this.db
      .prepare(
        "INSERT INTO workers VALUES(?,?) ON CONFLICT(id) DO UPDATE SET at=excluded.at",
      )
      .run(worker, now());
  }
  claim(worker) {
    return this.tx(() => {
      this.heartbeat(worker);
      if (this.globalStop()) return null;
      // Only internal deterministic jobs are retried after an expired lease. Browser outcomes are uncertain.
      this.db
        .prepare(
          "UPDATE jobs SET state=CASE WHEN action='desktop' THEN 'uncertain' WHEN attempts>=3 THEN 'error' ELSE 'queued' END,reason='Worker lease expired',lease=NULL,lease_until=NULL WHERE state='running' AND lease_until<?",
        )
        .run(now());
      const rows = this.db
        .prepare(
          "SELECT tenant,id FROM jobs WHERE state='queued' AND available<=? ORDER BY created LIMIT 100",
        )
        .all(now());
      for (const row of rows) {
        const j = this.job(row.tenant, row.id);
        const p = this.policy(j.tenant, j.agent, j.action, j.payload);
        if (p.state === "blocked") {
          this.db
            .prepare(
              "UPDATE jobs SET state='blocked',reason=? WHERE tenant=? AND id=?",
            )
            .run(p.reason, j.tenant, j.id);
          continue;
        }
        if (p.state === "approval") {
          const a = this.db
            .prepare(
              "SELECT * FROM approvals WHERE tenant=? AND job=? AND state='approved'",
            )
            .get(j.tenant, j.id);
          if (
            !a ||
            a.expires < now() ||
            a.digest !==
              hash({
                agent: j.agent,
                action: j.action,
                p: j.payload,
                revision: this.tenant(j.tenant).revision,
              })
          ) {
            this.db
              .prepare(
                "UPDATE jobs SET state='blocked',reason='Approval expired or policy changed' WHERE tenant=? AND id=?",
              )
              .run(j.tenant, j.id);
            continue;
          }
        }
        const lease = randomUUID();
        this.db
          .prepare(
            "UPDATE jobs SET state='running',attempts=attempts+1,lease=?,lease_until=?,updated=? WHERE tenant=? AND id=?",
          )
          .run(lease, now() + 60000, stamp(), j.tenant, j.id);
        this.audit(j.tenant, "worker:" + worker, "job.claimed", j.id);
        return this.job(j.tenant, j.id);
      }
      return null;
    });
  }
  assertJobPolicy(j) {
    const decision = this.policy(j.tenant, j.agent, j.action, j.payload);
    if (decision.state === "blocked") fail(403, decision.reason);
    if (decision.state === "approval") {
      const a = this.db
        .prepare(
          "SELECT * FROM approvals WHERE tenant=? AND job=? AND state='approved'",
        )
        .get(j.tenant, j.id);
      if (
        !a ||
        a.expires < now() ||
        a.digest !==
          hash({
            agent: j.agent,
            action: j.action,
            p: j.payload,
            revision: this.tenant(j.tenant).revision,
          })
      )
        fail(403, "Exact approval is no longer valid.");
    }
  }
  finish(j, result, state = "completed", reason = "Verified internal result") {
    const current = this.job(j.tenant, j.id);
    if (
      current.state !== "running" ||
      current.lease !== j.lease ||
      current.lease_until < now()
    )
      fail(409, "Job lease is no longer current.");
    this.assertRunning(j.tenant);
    safe(result);
    this.db
      .prepare(
        "UPDATE jobs SET state=?,reason=?,result=?,lease=NULL,lease_until=NULL,updated=? WHERE tenant=? AND id=?",
      )
      .run(state, reason, JSON.stringify(result), stamp(), j.tenant, j.id);
    this.audit(j.tenant, "worker", "job." + state, j.id);
  }
  lead(t, i) {
    const l = this.get(t, "lead", id(i));
    if (!l) fail(404, "Prospect not found.");
    if (l.mergedInto)
      fail(409, "Prospect was consolidated; use the retained record.");
    return l;
  }
  newLead(t, p, actor, distinct = false) {
    const name = text(p.name, 160),
      contact = email(p.email);
    const address = text(p.address ?? "", 400, true);
    const matches = this.list(t, "lead").filter(
      (l) =>
        (contact && l.email === contact) ||
        (normalize(l.name) === normalize(name) &&
          address &&
          normalize(l.address) === normalize(address)),
    );
    if (matches.length && !distinct)
      return {
        lead: matches[0].mergedInto
          ? this.lead(t, matches[0].mergedInto)
          : matches[0],
        duplicate: true,
      };
    const key = randomUUID();
    const lead = {
      id: key,
      name,
      email: contact,
      phone: text(p.phone ?? "", 60, true),
      address,
      source: text(p.source ?? "operator", 200),
      sourceUrl: text(p.sourceUrl ?? "", 1000, true),
      createdAt: stamp(),
      updatedAt: stamp(),
      facts: {
        intent: false,
        local: false,
        fit: false,
        potential: false,
        quality: false,
      },
      score: 0,
      priority: "research-only",
      stage: "captured",
      owner: "",
      optIn: false,
      responded: false,
      revision: 0,
    };
    this.put(t, "lead", key, lead);
    this.audit(t, actor, "lead.captured", key);
    return { lead, duplicate: false };
  }
  suppressed(t, l) {
    return !!this.get(t, "suppression", hash(l.email || l.id));
  }
  editLead(t, p, actor) {
    const l = this.lead(t, p.id);
    if (l.revision !== p.revision) fail(409, "Prospect changed; reload.");
    const facts = Object.fromEntries(
      Object.keys(weights).map((k) => [k, p.facts?.[k] === true]),
    );
    if (
      ![
        "captured",
        "verified",
        "qualified",
        "estimate",
        "appointment",
        "won",
        "lost",
        "handoff",
      ].includes(p.stage)
    )
      fail(400, "Invalid pipeline stage.");
    const score = scoreLead(facts, this.tenant(t).weights);
    const next = {
      ...l,
      facts,
      score,
      priority: priority(score),
      stage: p.stage,
      owner: text(p.owner ?? "", 100, true),
      optIn: p.optIn === true,
      revision: l.revision + 1,
      updatedAt: stamp(),
    };
    this.put(t, "lead", l.id, next);
    this.audit(t, actor, "lead.reviewed", l.id);
    return next;
  }
  previewImport(t, p) {
    const source = text(p.source, 160),
      cutoff = date(p.cutoff);
    const rows = parseCSV(p.csv);
    const existing = this.list(t, "lead");
    const seen = new Map();
    const preview = rows.map((r) => {
      const recordKey = hash(source + "\0" + r.licenseId),
        prior = this.get(t, "source", recordKey);
      let status = "new",
        leadId = "";
      if (seen.has(recordKey)) {
        status =
          hash(seen.get(recordKey)) === hash(r)
            ? "duplicate-row"
            : "conflicting-row";
      } else {
        seen.set(recordKey, r);
        if (prior) {
          status = prior.digest === hash(r) ? "unchanged" : "refresh";
          leadId = prior.leadId;
        } else {
          const match = existing.find(
            (l) =>
              (r.email && l.email === r.email) ||
              (normalize(l.name) === normalize(r.name) &&
                r.address &&
                normalize(l.address) === normalize(r.address)),
          );
          if (match) {
            status = "review-match";
            leadId = match.id;
          }
        }
      }
      return {
        ...r,
        recordKey,
        status,
        leadId,
        newlyLicensed: !!(
          r.issuedDate &&
          cutoff &&
          r.issuedDate >= cutoff &&
          r.issuedDate <= stamp().slice(0, 10)
        ),
      };
    });
    return {
      source,
      cutoff,
      rows: preview,
      token: hash({
        tenant: t,
        environment: this.environment,
        source,
        cutoff,
        rows: preview,
        revisions: existing.map((l) => [l.id, l.revision]),
      }),
      counts: preview.reduce(
        (o, r) => ((o[r.status] = (o[r.status] || 0) + 1), o),
        {},
      ),
    };
  }
  applyImport(t, p, actor) {
    const preview = this.previewImport(t, p);
    if (p.token !== preview.token)
      fail(409, "Import preview changed; review again.");
    if (preview.rows.some((r) => r.status === "conflicting-row"))
      fail(409, "Conflicting duplicate license IDs require corrected input.");
    const counts = { added: 0, refreshed: 0, unchanged: 0, review: 0 };
    for (const row of preview.rows) {
      if (row.status === "duplicate-row" || row.status === "unchanged") {
        counts.unchanged++;
        continue;
      }
      if (row.status === "review-match") {
        counts.review++;
        this.put(t, "duplicate-review", row.recordKey, {
          id: row.recordKey,
          source: preview.source,
          ...row,
        });
        continue;
      }
      let l;
      if (row.status === "refresh") {
        l = this.lead(t, row.leadId);
        counts.refreshed++;
      } else {
        const added = this.newLead(
          t,
          { ...row, source: preview.source },
          actor,
        );
        l = added.lead;
        if (added.duplicate) {
          counts.review++;
          this.put(t, "duplicate-review", row.recordKey, {
            id: row.recordKey,
            source: preview.source,
            ...row,
            leadId: l.id,
          });
          continue;
        }
        counts.added++;
      }
      // Government facts are kept separately; preserve owner notes, contact overrides, opt-outs and pipeline.
      this.put(t, "source", row.recordKey, {
        id: row.recordKey,
        source: preview.source,
        licenseId: row.licenseId,
        leadId: l.id,
        digest: hash({
          licenseId: row.licenseId,
          name: row.name,
          email: row.email,
          phone: row.phone,
          address: row.address,
          issuedDate: row.issuedDate,
          licenseStatus: row.licenseStatus,
          sourceUrl: row.sourceUrl,
        }),
        observedAt: stamp(),
        ...Object.fromEntries(
          [
            "name",
            "email",
            "phone",
            "address",
            "issuedDate",
            "licenseStatus",
            "sourceUrl",
            "newlyLicensed",
          ].map((k) => [k, row[k]]),
        ),
      });
      this.put(t, "lead", l.id, {
        ...l,
        updatedAt: stamp(),
        revision: l.revision + 1,
      });
    }
    this.audit(t, actor, "import.applied", JSON.stringify(counts));
    return counts;
  }
  resolveDuplicate(t, p, actor) {
    const r = this.get(t, "duplicate-review", id(p.id));
    if (!r) fail(404, "Duplicate review not found.");
    if (!["link", "separate"].includes(p.decision))
      fail(400, "Choose link or a confirmed distinct business.");
    let l = this.lead(t, p.leadId);
    if (l.id !== r.leadId)
      fail(409, "Choose the prospect shown in this review.");
    if (p.decision === "separate")
      l = this.newLead(t, { ...r, source: r.source }, actor, true).lead;
    const { recordKey, status, leadId, newlyLicensed, ...raw } = r;
    const canonical = Object.fromEntries(
      [
        "licenseId",
        "name",
        "email",
        "phone",
        "address",
        "issuedDate",
        "licenseStatus",
        "sourceUrl",
      ].map((k) => [k, raw[k]]),
    );
    this.put(t, "source", r.recordKey, {
      ...canonical,
      id: r.recordKey,
      source: r.source,
      leadId: l.id,
      digest: hash(canonical),
      newlyLicensed,
      observedAt: stamp(),
    });
    this.db
      .prepare(
        "DELETE FROM records WHERE tenant=? AND kind='duplicate-review' AND id=?",
      )
      .run(t, r.id);
    this.audit(t, actor, "duplicate.linked", r.id);
  }
  mergeLeads(t, p, actor) {
    const from = this.lead(t, p.from),
      to = this.lead(t, p.to);
    if (
      from.id === to.id ||
      from.mergedInto ||
      to.mergedInto ||
      from.revision !== p.fromRevision ||
      to.revision !== p.toRevision
    )
      fail(409, "Prospects changed; review both current records.");
    const conversations = this.list(t, "conversation").filter((c) =>
      [from.id, to.id].includes(c.leadId),
    );
    if (
      conversations.filter((c) => c.leadId === from.id).length &&
      conversations.filter((c) => c.leadId === to.id).length
    )
      fail(
        409,
        "Both prospects have conversations. Resolve ownership manually before consolidation.",
      );
    if (this.get(t, "handoff", from.id) || this.get(t, "handoff", to.id))
      fail(
        409,
        "A prepared operations handoff must be reconciled before consolidation.",
      );
    if (this.suppressed(t, from) || this.suppressed(t, to))
      this.put(t, "suppression", hash(to.email || to.id), {
        id: hash(to.email || to.id),
        leadId: to.id,
        at: stamp(),
      });
    for (const kind of ["source", "message", "conversation"])
      for (const r of this.list(t, kind))
        if (r.leadId === from.id)
          this.put(t, kind, r.id, {
            ...r,
            leadId: to.id,
            ...(kind === "conversation"
              ? {
                  owner: to.owner,
                  followUp: false,
                  requiresApproval: true,
                  status: "draft",
                }
              : {}),
          });
    this.db
      .prepare("UPDATE intake SET lead=? WHERE tenant=? AND lead=?")
      .run(to.id, t, from.id);
    this.put(t, "lead", from.id, {
      ...from,
      mergedInto: to.id,
      revision: from.revision + 1,
      updatedAt: stamp(),
    });
    this.put(t, "lead", to.id, {
      ...to,
      optIn: to.optIn && from.optIn,
      responded: to.responded || from.responded,
      revision: to.revision + 1,
      updatedAt: stamp(),
    });
    this.audit(t, actor, "lead.consolidated", from.id + " -> " + to.id);
  }
  intake(t, event, p, actor = "website") {
    id(event);
    const digest = hash(p);
    const prior = this.db
      .prepare("SELECT * FROM intake WHERE tenant=? AND event=?")
      .get(t, event);
    if (prior) {
      if (prior.digest !== digest)
        fail(409, "Event ID reused with different data.");
      return { leadId: prior.lead, duplicate: true };
    }
    const { lead, duplicate } = this.newLead(
      t,
      { ...p, source: "website" },
      actor,
    );
    this.put(t, "lead", lead.id, {
      ...lead,
      responded: true,
      optIn: p.optIn === true || lead.optIn,
      revision: lead.revision + 1,
    });
    this.db
      .prepare("INSERT INTO intake VALUES(?,?,?,?)")
      .run(t, event, digest, lead.id);
    this.response(t, lead.id, text(p.message, 4000), event, actor);
    this.enqueue(
      t,
      "qualification",
      "score",
      { leadId: lead.id },
      "intake:" + event,
      actor,
    );
    return { leadId: lead.id, duplicate };
  }
  response(t, leadId, message, event, actor) {
    const l = this.lead(t, leadId);
    const i = hash(leadId + "\0" + event);
    const previous = this.get(t, "message", i);
    if (previous) {
      if (previous.body !== message)
        fail(409, "Response event already identifies different content.");
      return;
    }
    this.put(t, "message", i, {
      id: i,
      leadId,
      direction: "inbound",
      body: text(message, 4000),
      at: stamp(),
      event: text(event, 160),
      channel: actor === "website" ? "website" : "operator",
    });
    this.put(t, "lead", l.id, {
      ...l,
      responded: true,
      revision: l.revision + 1,
    });
    for (const c of this.list(t, "conversation").filter(
      (c) => c.leadId === l.id,
    ))
      this.put(t, "conversation", c.id, { ...c, followUp: false });
    this.audit(t, actor, "response.received", i);
    stopAcquisition(this, t, l.id);
  }
  draft(t, leadId) {
    const l = this.lead(t, leadId),
      p = this.tenant(t);
    if (this.suppressed(t, l) || !l.owner || l.score < 50 || l.stage === "lost")
      fail(
        409,
        "Draft requires an assigned reviewed prospect, score of 50+, and no suppression.",
      );
    const i = hash(l.id + ":initial");
    const old = this.list(t, "conversation").find((c) => c.leadId === l.id);
    if (old) return old;
    const tailored = tailoredInitial(this, t, l, p);
    const body = `Hello ${l.name},\n\nI am contacting you on behalf of ${p.name} about your service needs. ${p.services ? `Our approved service scope is: ${p.services}. ` : ""}Would you like to discuss an estimate for ${l.address || "your property"}?\n\n${p.mailbox || "Business mailbox must be configured before delivery."}\nPlease let us know if you do not wish to be contacted again.`;
    const conversation = {
      id: i,
      leadId: l.id,
      owner: l.owner,
      body: tailored?.body ?? body,
      ...(tailored ? { subject: tailored.subject, sourceUrl: tailored.sourceUrl, delivery: tailored.delivery } : {}),
      status: "draft",
      channel: "business-email",
      followUp: !l.responded,
      requiresApproval: true,
      at: stamp(),
    };
    this.put(t, "conversation", i, conversation);
    return conversation;
  }
  account(t, p, actor) {
    const platform = id(p.platform);
    const existing = this.get(t, "account", platform);
    const next = {
      id: platform,
      url: text(p.url, 1000),
      free: p.free === true,
      noTrial: p.noTrial === true,
      noPayment: p.noPayment === true,
      permitted: p.permitted === true,
      pricingEvidence: text(p.pricingEvidence ?? "", 1000, true),
      verifiedAt: stamp(),
      owner: actor,
      revision: (existing?.revision ?? 0) + 1,
      status: existing?.status ?? "research",
      credentialRef: existing?.credentialRef ?? "",
    };
    let u;
    try {
      u = new URL(next.url);
    } catch {
      fail(400, "Use the official HTTPS signup URL.");
    }
    if (u.protocol !== "https:" || u.username || u.password)
      fail(400, "Use the official HTTPS signup URL.");
    next.host = u.hostname;
    if (
      this.list(t, "account").some(
        (a) =>
          a.id !== platform &&
          a.host.replace(/^www\./, "") === next.host.replace(/^www\./, ""),
      )
    )
      fail(
        409,
        "This company already has an account entry for that platform domain.",
      );
    if (existing?.host && existing.host !== next.host)
      fail(409, "An account platform cannot change domains.");
    this.put(t, "account", platform, next);
    this.audit(t, actor, "account.evidence-recorded", platform);
    return next;
  }
  evaluateAccount(t, platform) {
    const a = this.get(t, "account", platform);
    if (!a) fail(404, "Platform evaluation missing.");
    const p = this.tenant(t);
    const eligible =
      a.free &&
      a.noTrial &&
      a.noPayment &&
      a.permitted &&
      a.pricingEvidence &&
      now() - Date.parse(a.verifiedAt) < 86400000 &&
      p.mailbox &&
      p.facts &&
      p.domains.includes(a.host);
    const status = eligible ? "assisted-only" : "blocked";
    this.put(t, "account", a.id, {
      ...a,
      status,
      reason: eligible
        ? "No registration connector is approved. Open official signup and complete personal challenges yourself."
        : "Free pricing, delegation permission, business facts, mailbox and exact domain must all be verified.",
    });
    return { platform, status, reason: this.get(t, "account", a.id).reason };
  }
  schedule(t, p, actor) {
    const agent = id(p.agent),
      a = this.get(t, "agent", agent);
    if (effectiveAgent(this,t,agent)?.rootId===quantumCoordinator[0]||Object.hasOwn(p.payload??{},"quantumReviewId"))
      fail(403,"Quantum peer review is tied to a specific saved evaluation, not a recurring schedule.");
    if (!a || !["summary", "score", "research"].includes(a.capability))
      fail(
        403,
        "Only internal summary, scoring and assisted research schedules are allowed.",
      );
    if (!Number.isInteger(p.minutes) || p.minutes < 15 || p.minutes > 10080)
      fail(400, "Schedule interval must be 15 minutes–7 days.");
    const payload = this.validatePayload(a.capability, p.payload ?? {});
    this.put(t, "schedule", agent, {
      id: agent,
      agent,
      action: a.capability,
      payload,
      minutes: p.minutes,
      next: now() + p.minutes * 60000,
      enabled: p.enabled === true,
    });
    this.audit(t, actor, "schedule.updated", agent);
  }
  tick() {
    return this.tx(() => {
      if (this.globalStop()) return;
      for (const p of this.tenants()) {
        if (p.paused) continue;
        for (const s of this.list(p.id, "schedule"))
          if (s.enabled && s.next <= now()) {
            this.enqueue(
              p.id,
              s.agent,
              s.action,
              s.payload,
              "schedule:" + s.id + ":" + s.next,
              "scheduler",
            );
            this.put(p.id, "schedule", s.id, {
              ...s,
              next: now() + s.minutes * 60000,
            });
          }
      }
    });
  }
  summary(t) {
    const leads = this.list(t, "lead").filter((l) => !l.mergedInto);
    return {
      at: stamp(),
      leads: leads.length,
      qualified: leads.filter((l) => l.score >= 75).length,
      responseBacklog: this.list(t, "message").filter((m) => !m.handledAt)
        .length,
      estimates: leads.filter((l) => l.stage === "estimate").length,
      won: leads.filter((l) => l.stage === "won").length,
      pipelineValue: null,
      revenue: null,
      spend: 0,
      availability: "Local worker required; no 24/7 guarantee",
      priority: leads.filter((l) => l.score >= 75).map((l) => l.id),
    };
  }
  coordinate(t, acquisitionOnly = false) {
    const queued = [];
    for (const lead of this.list(t, "lead")) {
      if (acquisitionOnly && !this.get(t, "acquisition-evidence", lead.id)) continue;
      if (
        lead.mergedInto ||
        this.suppressed(t, lead) ||
        lead.responded ||
        ["won", "lost", "handoff"].includes(lead.stage)
      )
        continue;
      const draft = this.list(t, "conversation").some(
        (c) => c.leadId === lead.id,
      );
      const agent =
        lead.owner && lead.score >= 50 && !draft
          ? "communications"
          : lead.stage === "captured"
            ? "qualification"
            : null;
      if (agent) {
        const action = agent === "communications" ? "draft" : "score";
        queued.push(
          this.enqueue(
            t,
            agent,
            action,
            { leadId: lead.id },
            `supervisor:${action}:${lead.id}:${lead.revision}`,
            "sales-director",
          ).id,
        );
      }
    }
    return [...new Set(queued)];
  }
  execute(j, acquisitionDiscovery, acquisitionAutomation) {
    return this.tx(() => {
      const c = this.job(j.tenant, j.id);
      if (c.state !== "running" || c.lease !== j.lease || c.lease_until < now())
        fail(409, "Lease expired.");
      this.assertRunning(j.tenant);
      this.assertJobPolicy(j);
      let result,
        state = "completed",
        reason = "Verified internal result";
      const t = j.tenant,
        p = j.payload;
      switch (j.action) {
        case "summary":
          const effective=effectiveAgent(this,t,j.agent);
          if(effective?.rootId === financeAgent[0]) {
            result=financeCycle(this,t,effective);
            this.put(t,"summary",j.agent,result);
          } else if(effective?.rootId === executiveAgent[0]) {
            result=executiveCycle(this,t,effective);
            this.put(t,"summary",j.agent,result);
          } else if (effective?.rootId === contentAgent[0]) {
            result=contentCycle(this,t,effective);
            this.put(t,"summary",j.agent,result);
          } else if (effective?.rootId === groupResearchAgent[0]) {
            result=groupResearchCycle(this,t,effective);
            this.put(t,"summary",j.agent,result);
          } else if (effective?.rootId === managerAgent[0]) {
            result=managerCycle(this,t,effective);
            this.put(t,"summary",j.agent,result);
          } else if (effective?.rootId === performanceAgent[0]) {
            result=performanceCycle(this,t,effective);
            this.put(t,"summary",j.agent,result);
          } else if (effective?.rootId === complianceAgent[0]) {
            result=complianceCycle(this,t,effective);
            this.put(t,"summary",j.agent,result);
          } else if (effective?.rootId === successAgent[0]) {
            result=successCycle(this,t,effective);
            this.put(t,"summary",j.agent,result);
          } else if (effective?.rootId === acquisitionAgent[0]) {
            result = { ...acquisitionCycle(this, t, acquisitionDiscovery), automation: acquisitionAutomation || null,
              reviewJobs: activeCampaign(this,t) ? [] : this.coordinate(t, true) };
            if (acquisitionAutomation) result.mode = "scoped autonomous campaign; provider state: " + acquisitionAutomation.state;
            this.put(t, "summary", j.agent, result);
          } else {
            result = { ...this.summary(t), reviewJobs: this.coordinate(t) };
            this.put(t, "summary", "daily", result);
          }
          break;
        case "score": {
          const l = this.lead(t, p.leadId),
            score = scoreLead(l.facts, this.tenant(t).weights);
          result = { score, priority: priority(score) };
          this.put(t, "lead", l.id, {
            ...l,
            ...result,
            revision: l.revision + 1,
          });
          break;
        }
        case "draft":
          result = this.draft(t, p.leadId);
          break;
        case "import":
          result = this.previewImport(t, p);
          state = "assisted";
          reason = "Preview ready; controller must apply reviewed token.";
          break;
        case "research": {
          if(Object.hasOwn(c.payload,"quantumReviewId")){
            result=executeQuantumReview(this,c);
            reason="Deterministic Quantum specialist review; no external inference or action.";
            break;
          }
          const channel = this.get(t, "channel", p.channel);
          if (!channel) fail(404, "Channel not found.");
          result = { channel: channel.id, reason: channel.reason };
          state = "assisted";
          reason =
            "Research source requires permitted official access; no scraping performed.";
          break;
        }
        case "account":
          result = this.evaluateAccount(t, p.platform);
          state = result.status === "blocked" ? "blocked" : "assisted";
          reason = result.reason;
          break;
        case "handoff": {
          const l = this.lead(t, p.leadId);
          if (l.stage !== "won")
            fail(409, "Handoff requires an operator-confirmed won prospect.");
          result = {
            leadId: l.id,
            name: l.name,
            company: t,
            source: l.source,
            createdAt: stamp(),
            destination: "NEXUS Service Pro",
            state: "prepared",
            reason:
              "Service Pro remains authoritative; an accepted backend receipt is required before delivery can be claimed.",
          };
          this.put(t, "handoff", l.id, result);
          state = "assisted";
          reason = "Handoff prepared; no employee job created.";
          break;
        }
        case "desktop":
          state = "blocked";
          reason = "Use the authorized local browser companion worker.";
          result = {};
          break;
        default:
          fail(400, "Unsupported job.");
      }
      this.finish(j, result, state, reason);
      if(c.action==="research"&&Object.hasOwn(c.payload,"quantumReviewId"))synthesizeQuantumReview(this,c);
      return result;
    });
  }
  error(j, retry = false) {
    return this.tx(() => {
      const c = this.job(j.tenant, j.id);
      if (c.state !== "running" || c.lease !== j.lease) return;
      const state =
        retry && j.action !== "desktop" && j.attempts < 3 ? "queued" : "error";
      this.db
        .prepare(
          "UPDATE jobs SET state=?,reason=?,available=?,lease=NULL,lease_until=NULL,updated=? WHERE tenant=? AND id=?",
        )
        .run(
          state,
          "Worker failed; details withheld from model and browser logs",
          now() + j.attempts * 5000,
          stamp(),
          j.tenant,
          j.id,
        );
      this.audit(j.tenant, "worker", "job." + state, j.id);
    });
  }
  snapshot(t) {
    this.tenant(t);
    const jobs = this.db
      .prepare(
        "SELECT id FROM jobs WHERE tenant=? ORDER BY created DESC LIMIT 100",
      )
      .all(t)
      .map((r) => this.job(t, r.id));
    const workers = this.db.prepare("SELECT id,at FROM workers").all();
    const research=groupResearchView(this,t);
    const content=contentView(this,t,research.at,research);
    return {
      tenant: this.tenant(t),
      tenants: this.tenants().map((p) => ({ id: p.id, name: p.name })),
      globalStop: this.globalStop(),
      agents: agentPolicyView(this, t).map((a) => ({
        ...a,
        lastSuccess: this.db
          .prepare(
            "SELECT MAX(updated) as at FROM jobs WHERE tenant=? AND agent=? AND state='completed'",
          )
          .get(t, a.id).at,
        nextSchedule: this.get(t, "schedule", a.id)?.enabled
          ? this.get(t, "schedule", a.id).next
          : null,
      })),
      channels: this.list(t, "channel").map((c) =>
        c.id === "website"
          ? {
              ...c,
              status: "configuration-required",
              reason:
                "Signed intake implemented; configure scoped service credentials and verify the sender before claiming live connectivity.",
            }
          : c,
      ),
      jobs,
      approvals: this.db
        .prepare("SELECT * FROM approvals WHERE tenant=? AND state='pending'")
        .all(t)
        .map((a) => ({ ...a, jobDetails: this.job(t, a.job) })),
      leads: this.list(t, "lead")
        .filter((l) => !l.mergedInto)
        .map((l) => ({
          ...l,
          suppressed: this.suppressed(t, l),
        })),
      sources: this.list(t, "source"),
      duplicates: this.list(t, "duplicate-review"),
      conversations: this.list(t, "conversation"),
      messages: this.list(t, "message"),
      accounts: this.list(t, "account"),
      credentialRefs: this.db
        .prepare("SELECT id FROM records WHERE tenant=? AND kind='credential'")
        .all(t)
        .map((r) => r.id),
      schedules: this.list(t, "schedule"),
      desktop: this.list(t, "desktop-session"),
      summary: this.summary(t),
      clientSuccess: successView(this,t),
      campaignCompliance: complianceView(this,t),
      performanceAnalyst: performanceView(this,t),
      campaignManager: managerView(this,t,research.at,research,content),
      contentMarketing: content,
      groupResearch: research,
      quantumIntelligence: quantumView(this,t),
      acquisition: {
        node: acquisitionNode,
        evidence: this.list(t, "acquisition-evidence"),
        threads: this.list(t, "acquisition-thread"),
        replies: this.list(t, "acquisition-reply"),
        campaign: this.get(t, "acquisition-campaign", "active"),
        outbound: this.list(t, "acquisition-outbound"),
        summary: this.get(t, "summary", acquisitionAgent[0]),
      },
      agentGraph: {
        nodes: agentPolicyView(this,t).map(a=>({id:a.id,label:a.name,rootId:a.rootId,depth:a.depth,
          status:a.retired?"retired":a.paused?"paused":"registered",capability:a.capability})),
        edges: this.list(t,"agent").filter(a=>a.parentId).map(a=>({source:a.parentId,target:a.id,type:"delegates"})),
      },
      workers: workers.map((w) => ({ ...w, online: now() - w.at < 30000 })),
      audit: this.db
        .prepare(
          "SELECT * FROM audit WHERE tenant=? ORDER BY seq DESC LIMIT 100",
        )
        .all(t),
    };
  }
  command(t, p, actor) {
    this.tenant(t);
    return this.tx(() => {
      switch (p.op) {
        case "quantum.business.preview":
          return {businessContext:prepareBusinessContext(this,t,p)};
        case "finance.period.record":
          recordFinance(this,t,p,actor);
          break;
        case "quantum.finance.preview":
          return {financeContext:prepareFinance(this,t,p)};
        case "quantum.executive.preview":
          return {executiveContext:prepareExecutive(this,t,p)};
        case "quantum.finance.evaluate":
        case "quantum.executive.evaluate":
        case "quantum.evaluate":
          runQuantum(this,t,p,actor);
          break;
        case "quantum.coordinate":
          startQuantumReview(this,t,p,actor);
          break;
        case "quantum.feedback":
          recordQuantumFeedback(this,t,p,actor);
          break;
        case "status.refresh":
          break;
        case "profile.save":
          this.setProfile(t, p, actor);
          break;
        case "tenant.create":
          this.createTenant(id(p.id), p.name, actor);
          break;
        case "pause":
          this.stop(t, p.global === true, p.paused, actor);
          break;
        case "agent.save": {
          const a = this.get(t, "agent", id(p.id));
          if (
            !a || a.parentId ||
            !["autonomous", "supervised", "approval-required"].includes(
              p.mode,
            ) ||
            typeof p.paused !== "boolean"
          )
            fail(400, "Invalid agent settings.");
          this.put(t, "agent", a.id, { ...a, mode: p.mode, paused: p.paused });
          const profile = this.tenant(t);
          this.put(t, "tenant", "profile", {
            ...profile,
            revision: profile.revision + 1,
          });
          this.audit(t, actor, "agent.updated", a.id);
          break;
        }
        case "subagent.create": {
          const {tenant: _tenant, ...command} = p;
          createSubagent(this, t, command, actor);
          break;
        }
        case "subagent.pause": {
          const {tenant: _tenant, ...command} = p;
          pauseSubagent(this, t, command, actor);
          break;
        }
        case "subagent.retire": {
          const {tenant: _tenant, ...command} = p;
          retireSubagent(this, t, command, actor);
          break;
        }
        case "job.create":
          this.enqueue(t, p.agent, p.action, p.payload, p.dedupe, actor);
          break;
        case "approval.decide":
          if (typeof p.allow !== "boolean")
            fail(400, "Choose an approval decision.");
          this.decide(t, p.id, p.allow, actor);
          break;
        case "lead.merge":
          this.mergeLeads(t, p, actor);
          break;
        case "lead.create":
          this.newLead(t, p, actor);
          break;
        case "acquisition.observe":
          observeProspects(this, t, p, actor);
          break;
        case "acquisition.campaign.save":
          saveCampaign(this, t, p, actor);
          break;
        case "acquisition.receipt":
          recordReceipt(this, t, p, actor);
          break;
        case "acquisition.reply":
          recordReply(this, t, p, actor);
          break;
        case "acquisition.followup.review":
          approveFollowUp(this, t, p, actor);
          break;
        case "success.event.record":
          recordSuccessEvent(this,t,p,actor);
          break;
        case "success.task.complete":
          completeSuccessTask(this,t,p,actor);
          break;
        case "content-marketing.brief.save":
          saveContentBrief(this,t,p,actor);
          break;
        case "content-marketing.proposal.stage":
          stageContentProposal(this,t,p,actor);
          break;
        case "group-research.brief.save":
          saveResearchBrief(this,t,p,actor);
          break;
        case "group-research.observation.record":
          recordGroupObservation(this,t,p,actor);
          break;
        case "campaign-manager.plan.save":
          saveManagerPlan(this,t,p,actor);
          break;
        case "campaign-manager.handoff.queue":
          queueManagerHandoff(this,t,p,actor);
          break;
        case "performance.observation.record":
          recordPerformance(this,t,p,actor);
          break;
        case "compliance.rule.save":
          saveGroupRule(this,t,p,actor);
          break;
        case "compliance.draft.save":
          saveComplianceDraft(this,t,p,actor);
          break;
        case "compliance.history.record":
          recordHistory(this,t,p,actor);
          break;
        case "compliance.tracker.import":
          importTracker(this,t,p,actor);
          break;
        case "lead.save":
          this.editLead(t, p, actor);
          break;
        case "lead.suppress": {
          const l = this.lead(t, p.id);
          this.put(t, "suppression", hash(l.email || l.id), {
            id: hash(l.email || l.id),
            leadId: l.id,
            at: stamp(),
          });
          for (const c of this.list(t, "conversation").filter(
            (c) => c.leadId === l.id,
          ))
            this.put(t, "conversation", c.id, {
              ...c,
              followUp: false,
              status: "suppressed",
            });
          this.audit(t, actor, "lead.opted-out", l.id);
          stopAcquisition(this, t, l.id);
          break;
        }
        case "import.preview":
          return this.previewImport(t, p);
        case "import.apply":
          return this.applyImport(t, p, actor);
        case "duplicate.link":
          this.resolveDuplicate(t, p, actor);
          break;
        case "account.save":
          this.account(t, p, actor);
          break;
        case "account.credential": {
          const a = this.get(t, "account", id(p.id));
          if (!a || !this.get(t, "credential", id(p.ref)))
            fail(404, "Account or credential reference not found.");
          this.put(t, "account", a.id, { ...a, credentialRef: p.ref });
          this.audit(t, actor, "account.credential-bound", a.id);
          break;
        }
        case "account.receipt": {
          const a = this.get(t, "account", id(p.id));
          if (!a) fail(404, "Account not found.");
          const status = p.status;
          if (
            ![
              "created-owner-reported",
              "verification-required",
              "security-challenge",
              "revoked",
            ].includes(status)
          )
            fail(400, "Invalid account receipt status.");
          this.put(t, "account", a.id, {
            ...a,
            status,
            receipt: text(p.receipt, 1000),
            receiptAt: stamp(),
          });
          this.audit(t, actor, "account.owner-receipt", a.id);
          break;
        }
        case "schedule.save":
          this.schedule(t, p, actor);
          break;
        case "response.ack": {
          const m = this.get(t, "message", id(p.id));
          if (!m) fail(404, "Response not found.");
          this.put(t, "message", m.id, {
            ...m,
            handledAt: stamp(),
            handledBy: actor,
          });
          this.audit(t, actor, "response.handled", m.id);
          break;
        }
        case "response.record":
          this.response(t, p.leadId, p.message, p.event, actor);
          break;
        case "draft.approve": {
          const c = this.get(t, "conversation", id(p.id));
          if (!c) fail(404, "Conversation not found.");
          const l = this.lead(t, c.leadId);
          if (
            this.suppressed(t, l) ||
            l.responded ||
            l.score < 50 ||
            c.owner !== l.owner
          )
            fail(409, "Contact permission, response or ownership changed.");
          // Recheck portfolio-wide suppression/ownership and the current offer.
          const currentDraft = tailoredInitial(this, t, l, this.tenant(t));
          if (currentDraft && (c.body !== currentDraft.body || c.subject !== currentDraft.subject))
            fail(409, "Tailored content changed; contact requires a fresh reviewed draft.");
          this.put(t, "conversation", c.id, {
            ...c,
            status: "approved-for-assisted-review",
            requiresApproval: false,
          });
          this.audit(t, actor, "draft.approved", c.id);
          break;
        }
        case "desktop.revoke": {
          const s = this.get(t, "desktop-session", id(p.id));
          if (!s) fail(404, "Companion not found.");
          this.put(t, "desktop-session", s.id, { ...s, revoked: true });
          this.audit(t, actor, "desktop.revoked", s.id);
          break;
        }
        default:
          fail(400, "Unsupported operations command.");
      }
      return this.snapshot(t);
    });
  }
}

