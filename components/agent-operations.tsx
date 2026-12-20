"use client";
import { useEffect, useRef, useState } from "react";
import AcquisitionConnections from "./acquisition-connections";
import ClientSuccess from "./client-success";
import CampaignCompliance from "./campaign-compliance";
import QuantumIntelligence from "./quantum-intelligence";
type Snapshot = Record<string, any>;
export default function AgentOperations({ disabled }: { disabled: boolean }) {
  const [company, setCompany] = useState("gulf-wing-cohosting"),
    [data, setData] = useState<Snapshot | null>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [section, setSection] = useState("Dashboard"),
    [csv, setCSV] = useState(""),
    [source, setSource] = useState(""),
    [cutoff, setCutoff] = useState(""),
    [preview, setPreview] = useState<any>(null),
    [profile, setProfile] = useState<any>(null);
  const epoch = useRef(0),
    current = useRef(company);
  current.current = company;
  useEffect(()=>{if(new URLSearchParams(window.location.search).get("section")==="executive")setSection("Quantum Intelligence");},[]);
  useEffect(() => {
    const n = ++epoch.current;
    setData(null);
    setPreview(null);
    setCSV("");
    setSource("");
    setCutoff("");
    setProfile(null);
    setError("");
    if (disabled) return;
    const abort = new AbortController();
    fetch("/api/sync/operations?tenant=" + encodeURIComponent(company), {
      signal: abort.signal,
    })
      .then(async (r) => {
        const s = await r.json();
        if (!r.ok) throw Error(s.error || "Could not load operations.");
        if (n === epoch.current) {
          setData(s);
          setProfile(s.tenant);
        }
      })
      .catch((e) => {
        if (!abort.signal.aborted) setError(e.message);
      });
    return () => abort.abort();
  }, [company, disabled]);
  async function command(p: Record<string, any>) {
    const t = company,
      n = epoch.current;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await fetch("/api/sync/operations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...p, tenant: t }),
      });
      const v = await r.json();
      if (!r.ok) throw Error(v.error || "Operation rejected.");
      if (current.current !== t || epoch.current !== n) return null;
      if (p.op === "import.preview" || p.op === "legacy.preview") {
        setPreview(v);
        return v;
      }
      if (p.op === "draft.export") {
        const a = document.createElement("a"),
          url = URL.createObjectURL(
            new Blob([v.content], { type: "message/rfc822" }),
          );
        a.href = url;
        a.download = v.filename;
        a.click();
        URL.revokeObjectURL(url);
      }
      if (v.agents) {
        setData(v);
        setProfile(v.tenant);
      } else {
        const refreshed = await fetch(
          "/api/sync/operations?tenant=" + encodeURIComponent(t),
        );
        const next = await refreshed.json();
        if (!refreshed.ok) throw Error(next.error || "Refresh failed.");
        if (current.current === t && epoch.current === n) {
          setData(next);
          setProfile(next.tenant);
        }
      }
      setNotice(
        p.op === "import.apply"
          ? "Import applied. Government facts remain separately attributed."
          : p.op === "quantum.finance.preview"
            ? "Financial assumptions prepared for review; no evaluation saved or spending authorized."
            : p.op === "finance.period.record"
            ? "Controller-attested financial report saved. No accounting or payment posted."
            : p.op === "quantum.executive.preview"
            ? "Executive assumptions prepared for review; nothing saved or executed."
            : p.op === "quantum.business.preview"
            ? "Business benchmarks loaded for review; nothing evaluated or executed."
            : p.op === "quantum.propose"
            ? "Local AI draft saved for review. No strategy has been evaluated or executed."
            : p.op === "quantum.goal.task"
              ? "Adaptive planning task saved in Foundation; no strategy executed."
              : "Saved. No external delivery is implied.",
      );
      return v;
    } catch (e) {
      if (current.current === t)
        setError(e instanceof Error ? e.message : "Operation failed.");
      return null;
    } finally {
      setBusy(false);
    }
  }
  const locked = disabled || busy;
  const hasHolding=!!data?.tenants?.some((t:any)=>t.id==="gulf-wing-holdings");
  async function openHolding(){
    if(locked)return;
    if(hasHolding){setCompany("gulf-wing-holdings");return;}
    const saved=await command({op:"tenant.create",id:"gulf-wing-holdings",name:"Gulf Wing Holding Company"});
    if(saved)setCompany("gulf-wing-holdings");
  }
  const run = (a: any, payload: Record<string, any> = {}) =>
    command({
      op: "job.create",
      agent: a.id,
      action: a.capability,
      payload,
      dedupe: crypto.randomUUID(),
    });
  return (
    <section aria-label="Agent operations" className="agent-operations">
      <section className="nexus-card">
        <h2>Agent Operations · Sales &amp; Client Acquisition</h2>
        <p>
          Shared local workers, company-scoped records and reviewable actions.
          Start the local worker to process queued jobs.
        </p>
        {disabled && (
          <p>Pair a Controller device to manage private operations.</p>
        )}
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        <label>
          Company
          <select
            aria-label="Company"
            value={company}
            disabled={locked}
            onChange={(e) => setCompany(e.target.value)}
          >
            {(data?.tenants ?? [{ id: company, name: company }]).map(
              (t: any) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ),
            )}
          </select>
        </label>
        <div className="nexus-actions">
          <button
            disabled={locked}
            onClick={() => command({ op: "status.refresh" })}
          >
            Refresh status
          </button>
          <button
            disabled={locked || !data}
            onClick={() =>
              command({ op: "pause", global: true, paused: !data?.globalStop })
            }
          >
            {data?.globalStop
              ? "Release global stop"
              : "Emergency stop all agents"}
          </button>
          <button
            disabled={locked || !data}
            onClick={() =>
              command({ op: "pause", paused: !data?.tenant.paused })
            }
          >
            {data?.tenant.paused ? "Resume company" : "Pause company"}
          </button>
        </div>
        <nav aria-label="Operations views" className="nexus-actions">
          {[
            "Dashboard",
            "Lead radar & CRM",
            "Client success",
            "Campaign compliance",
            "Quantum Intelligence",
            "Import records",
            "Inbox & drafts",
            "Agents & jobs",
            "Accounts & channels",
            "Desktop",
            "Company settings",
          ].map((s) => (
            <button
              key={s}
              aria-pressed={section === s}
              onClick={() => setSection(s)}
            >
              {s}
            </button>
          ))}
        </nav>
      </section>
      {data && (
        <>
          {section === "Quantum Intelligence" && data.quantumIntelligence && <QuantumIntelligence key={company} data={data.quantumIntelligence} locked={locked} command={command} openHolding={()=>void openHolding()} hasHolding={hasHolding} />}
          {section === "Dashboard" && <AcquisitionConnections key={company} tenant={company} />}
          {section === "Client success" && data.clientSuccess && <ClientSuccess key={company} data={data.clientSuccess} locked={locked} command={command} run={()=>void run(data.agents.find((a:any)=>a.id==="client-success"))} agent={data.agents.find((a:any)=>a.id==="client-success")} />}
          {section === "Campaign compliance" && data.campaignCompliance && <CampaignCompliance key={company} data={data.campaignCompliance} leads={data.leads} locked={locked} command={command} run={()=>void run(data.agents.find((a:any)=>a.id==="campaign-compliance"))} agent={data.agents.find((a:any)=>a.id==="campaign-compliance")} />}
          {section === "Dashboard" && (
            <section className="nexus-card">
              <h3>Executive sales dashboard</h3>
              <dl className="ops-metrics">
                {[
                  ["Prospects", data.summary.leads],
                  ["Priority prospects", data.summary.qualified],
                  ["Estimates", data.summary.estimates],
                  ["Won", data.summary.won],
                  ["Response backlog", data.summary.responseBacklog],
                  ["New discretionary spend", "$0"],
                  ["Revenue / pipeline value", "Not connected"],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
              <p>
                Worker:{" "}
                {data.workers.some((w: any) => w.online)
                  ? "online heartbeat"
                  : "offline / no recent heartbeat"}
                . Continuous availability requires an awake host.
              </p>
              <p>
                Existing co-hosting records and Zone 1–7 campaigns remain in
                their current workspace.
              </p>
              <div className="nexus-actions">
                <button
                  disabled={locked}
                  onClick={() =>
                    run(data.agents.find((a: any) => a.id === "director"))
                  }
                >
                  Queue daily summary
                </button>
              </div>
              <details>
                <summary>Recent audit</summary>
                {data.audit.slice(0, 20).map((e: any) => (
                  <p key={e.seq}>
                    {e.at} · {e.actor} · {e.type} · {e.ref}
                  </p>
                ))}
              </details>
            </section>
          )}
          {section === "Lead radar & CRM" && (
            <>
              <section className="nexus-card">
                <h3>Capture a prospect</h3>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    command({
                      op: "lead.create",
                      name: f.get("name"),
                      email: f.get("email"),
                      address: f.get("address"),
                      source: f.get("source"),
                    });
                  }}
                >
                  <label>
                    Business name
                    <input name="name" required maxLength={160} />
                  </label>
                  <label>
                    Business email
                    <input name="email" type="email" maxLength={240} />
                  </label>
                  <label>
                    Address
                    <input name="address" maxLength={400} />
                  </label>
                  <label>
                    Source reference
                    <input name="source" required maxLength={200} />
                  </label>
                  <div className="nexus-actions">
                    <button disabled={locked}>Capture prospect</button>
                  </div>
                </form>
              </section>
              <section className="nexus-card">
                <h3>Consolidate reviewed duplicate prospects</h3>
                <p>
                  Retain the chosen prospect and archive the duplicate with its
                  original history. Conflicting conversations or handoffs block
                  consolidation.
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    const from = data.leads.find(
                        (l: any) => l.id === f.get("from"),
                      ),
                      to = data.leads.find((l: any) => l.id === f.get("to"));
                    if (from && to)
                      command({
                        op: "lead.merge",
                        from: from.id,
                        to: to.id,
                        fromRevision: from.revision,
                        toRevision: to.revision,
                      });
                  }}
                >
                  <label>
                    Duplicate prospect
                    <select name="from" required>
                      {data.leads.map((l: any) => (
                        <option key={l.id} value={l.id}>
                          {l.name} · {l.id.slice(0, 8)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Retain prospect
                    <select name="to" required>
                      {data.leads.map((l: any) => (
                        <option key={l.id} value={l.id}>
                          {l.name} · {l.id.slice(0, 8)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="business-check">
                    <input type="checkbox" required />I reviewed both records
                    and confirm they represent the same prospect
                  </label>
                  <div className="nexus-actions">
                    <button disabled={locked || data.leads.length < 2}>
                      Consolidate reviewed prospects
                    </button>
                  </div>
                </form>
              </section>
              {data.leads.map((l: any) => (
                <Lead
                  key={l.id + ":" + l.revision}
                  lead={l}
                  locked={locked}
                  onSave={command}
                  agents={data.agents}
                  run={run}
                />
              ))}
            </>
          )}
          {section === "Import records" && (
            <section className="nexus-card">
              <h3>Government-records import</h3>
              <p>
                Upload an official CSV export. Required columns:
                license_id,name. Optional:
                email,phone,address,issued_date,status,source_url. Dates use
                YYYY-MM-DD. Maximum 1 MB / 1,000 rows.
              </p>
              <label>
                Issuing agency and jurisdiction
                <input
                  value={source}
                  onChange={(e) => {
                    setSource(e.target.value);
                    setPreview(null);
                  }}
                  maxLength={160}
                />
              </label>
              <label>
                Newly licensed since
                <input
                  type="date"
                  value={cutoff}
                  onChange={(e) => {
                    setCutoff(e.target.value);
                    setPreview(null);
                  }}
                />
              </label>
              <label>
                Official CSV file
                <input
                  type="file"
                  accept=".csv,text/csv"
                  disabled={locked}
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      if (f.size > 1000000) {
                        setError("CSV limit is 1 MB.");
                        return;
                      }
                      const importEpoch = epoch.current,
                        importCompany = company;
                      const contents = await f.text();
                      if (
                        epoch.current !== importEpoch ||
                        current.current !== importCompany
                      )
                        return;
                      setCSV(contents);
                      setPreview(null);
                    }
                  }}
                />
              </label>
              <label>
                CSV contents
                <textarea
                  value={csv}
                  onChange={(e) => {
                    setCSV(e.target.value);
                    setPreview(null);
                  }}
                  rows={6}
                />
              </label>
              <div className="nexus-actions">
                <button
                  disabled={locked || !csv || !source}
                  onClick={() =>
                    command({ op: "import.preview", csv, source, cutoff })
                  }
                >
                  Preview import
                </button>
                {preview && (
                  <button
                    disabled={locked}
                    onClick={async () => {
                      const result = await command({
                        op: "import.apply",
                        csv,
                        source,
                        cutoff,
                        token: preview.token,
                      });
                      if (result) setPreview(null);
                    }}
                  >
                    Apply reviewed import
                  </button>
                )}
              </div>
              {preview && (
                <>
                  <p>Preview counts: {JSON.stringify(preview.counts)}</p>
                  <div className="ops-list">
                    {preview.rows.map((r: any, i: number) => (
                      <p key={i}>
                        {r.name} · {r.licenseId} · {r.status}
                        {r.newlyLicensed ? " · newly licensed" : ""}
                      </p>
                    ))}
                  </div>
                </>
              )}
              <h4>Existing Nexus co-hosting prospects</h4>
              <p>
                Prepare a CSV from current Lead records without changing the
                original business workspace. Review it through the same
                importer.
              </p>
              <div className="nexus-actions">
                <button
                  disabled={locked || company !== "gulf-wing-cohosting"}
                  onClick={async () => {
                    const r = await command({ op: "legacy.preview" });
                    if (r) {
                      setCSV(r.csv);
                      setSource(r.source);
                      setCutoff("");
                      setPreview(null);
                    }
                  }}
                >
                  Prepare existing leads for review
                </button>
              </div>
              <h4>Possible duplicates</h4>
              {data.duplicates.length === 0 && (
                <p>No pending duplicate reviews.</p>
              )}
              {data.duplicates.map((r: any) => (
                <div key={r.id}>
                  <p>
                    {r.name} · {r.licenseId} matches{" "}
                    {data.leads.find((l: any) => l.id === r.leadId)?.name}.
                    Linking retains both source history and the existing lead.
                  </p>
                  <div className="nexus-actions">
                    <button
                      disabled={locked}
                      onClick={() =>
                        command({
                          op: "duplicate.link",
                          id: r.id,
                          leadId: r.leadId,
                          decision: "link",
                        })
                      }
                    >
                      Link reviewed source
                    </button>
                    <button
                      disabled={locked}
                      onClick={() =>
                        command({
                          op: "duplicate.link",
                          id: r.id,
                          leadId: r.leadId,
                          decision: "separate",
                        })
                      }
                    >
                      Keep as a distinct business
                    </button>
                  </div>
                </div>
              ))}
              <details>
                <summary>Attributed government facts</summary>
                {data.sources.map((r: any) => (
                  <p key={r.id}>
                    {r.name} · {r.licenseId} ·{" "}
                    {r.licenseStatus || "Status not supplied"} · issued{" "}
                    {r.issuedDate || "unknown"} · observed {r.observedAt}
                  </p>
                ))}
              </details>
            </section>
          )}
          {section === "Inbox & drafts" && (
            <section className="nexus-card">
              <h3>Unified response inbox and drafts</h3>
              <p>
                Signed website intake is available when configured. Email
                delivery is assisted; an exported draft is never marked sent.
                Responses and opt-outs stop follow-up.
              </p>
              {data.messages.map((m: any) => (
                <article key={m.id}>
                  <h4>
                    {data.leads.find((l: any) => l.id === m.leadId)?.name} ·{" "}
                    {m.channel}
                  </h4>
                  <p>{m.body}</p>
                  <p>
                    {m.at} ·{" "}
                    {m.handledAt
                      ? "Handled by " + m.handledBy
                      : "Awaiting review"}
                  </p>
                  <div className="nexus-actions">
                    <button
                      disabled={locked || !!m.handledAt}
                      onClick={() => command({ op: "response.ack", id: m.id })}
                    >
                      Mark response handled
                    </button>
                  </div>
                </article>
              ))}
              {data.conversations.map((c: any) => (
                <article key={c.id}>
                  <h4>
                    {data.leads.find((l: any) => l.id === c.leadId)?.name} ·{" "}
                    {c.status}
                  </h4>
                  <p className="ops-pre">{c.body}</p>
                  <p>
                    Conversation owner: {c.owner} · Follow-up:{" "}
                    {c.followUp ? "pending review" : "stopped"}
                  </p>
                  <div className="nexus-actions">
                    <button
                      disabled={locked || !c.requiresApproval}
                      onClick={() => command({ op: "draft.approve", id: c.id })}
                    >
                      Approve assisted draft
                    </button>
                    <button
                      disabled={locked || c.requiresApproval}
                      onClick={() => command({ op: "draft.export", id: c.id })}
                    >
                      Export email draft
                    </button>
                  </div>
                </article>
              ))}
              {!data.messages.length && !data.conversations.length && (
                <p>No responses or prepared drafts yet.</p>
              )}
            </section>
          )}
          {section === "Agents & jobs" && (
            <>
              <section className="nexus-card">
                <h3>Approval queue</h3>
                {!data.approvals.length && <p>No pending approvals.</p>}
                {data.approvals.map((a: any) => {
                  const j =
                    a.jobDetails || data.jobs.find((j: any) => j.id === a.job);
                  return (
                    <article key={a.id}>
                      <h4>
                        {j?.agent} · {j?.action}
                      </h4>
                      <pre className="ops-pre">
                        {JSON.stringify(j?.payload, null, 2)}
                      </pre>
                      <p>Expires {new Date(a.expires).toLocaleString()}</p>
                      <div className="nexus-actions">
                        <button
                          disabled={locked}
                          onClick={() =>
                            command({
                              op: "approval.decide",
                              id: a.id,
                              allow: true,
                            })
                          }
                        >
                          Approve exact operation
                        </button>
                        <button
                          disabled={locked}
                          onClick={() =>
                            command({
                              op: "approval.decide",
                              id: a.id,
                              allow: false,
                            })
                          }
                        >
                          Deny
                        </button>
                      </div>
                    </article>
                  );
                })}
              </section>
              {data.agents.map((a: any) => (
                <section className="nexus-card" key={a.id}>
                  <h3>{a.name}</h3>
                  <p>
                    {a.division} · {a.capability} ·{" "}
                    {a.paused ? "paused" : a.mode}.{" "}
                    {a.rootId === "quantum-coordinator" ? "Internal peer review; request work from Quantum Intelligence." : ["research", "account", "handoff"].includes(a.capability)
                      ? "External execution assisted or blocked until connected."
                      : "Internal worker capability available."}
                  </p>
                  <p>
                    Latest job:{" "}
                    {data.jobs.find((j: any) => j.agent === a.id)?.state ||
                      "not run"}{" "}
                    · Last successful run: {a.lastSuccess || "none"} · Next
                    schedule:{" "}
                    {a.nextSchedule
                      ? new Date(a.nextSchedule).toLocaleString()
                      : "not scheduled"}
                  </p>
                  <label>
                    Mode
                    <select
                      value={a.mode}
                      disabled={locked || (a.rootId === 'quantum-coordinator' && !!a.parentId)}
                      onChange={(e) =>
                        command({
                          op: "agent.save",
                          id: a.id,
                          mode: e.target.value,
                          paused: a.paused,
                        })
                      }
                    >
                      {["autonomous", "supervised", "approval-required"].map(
                        (m) => (
                          <option key={m}>{m}</option>
                        ),
                      )}
                    </select>
                  </label>
                  <div className="nexus-actions">
                    <button
                      disabled={locked}
                      onClick={() =>
                        command(a.rootId === 'quantum-coordinator' && a.parentId ? {op:"subagent.pause",id:a.id,paused:!a.paused} : {
                          op: "agent.save",
                          id: a.id,
                          mode: a.mode,
                          paused: !a.paused,
                        })
                      }
                    >
                      {a.paused ? "Resume agent" : "Pause agent"}
                    </button>
                    {a.capability === "summary" && (
                      <button disabled={locked} onClick={() => run(a)}>
                        Queue summary
                      </button>
                    )}
                    {a.capability === "research" && a.rootId !== "quantum-coordinator" && (
                      <button
                        disabled={locked}
                        onClick={() => run(a, { channel: "channel-0" })}
                      >
                        Prepare assisted research
                      </button>
                    )}
                  </div>
                  {a.capability === "summary" && (
                    <div className="nexus-actions">
                      <button
                        disabled={locked}
                        onClick={() =>
                          command({
                            op: "schedule.save",
                            agent: a.id,
                            minutes: 1440,
                            payload: {},
                            enabled: true,
                          })
                        }
                      >
                        Schedule daily summary
                      </button>
                      <button
                        disabled={locked}
                        onClick={() =>
                          command({
                            op: "schedule.save",
                            agent: a.id,
                            minutes: 1440,
                            payload: {},
                            enabled: false,
                          })
                        }
                      >
                        Disable summary schedule
                      </button>
                    </div>
                  )}
                </section>
              ))}
              <section className="nexus-card">
                <h3>Persistent jobs and schedules</h3>
                {data.schedules.map((s: any) => (
                  <p key={s.id}>
                    {s.agent} · {s.enabled ? "enabled" : "disabled"} · next{" "}
                    {new Date(s.next).toLocaleString()}
                  </p>
                ))}
                {data.jobs.map((j: any) => (
                  <details key={j.id}>
                    <summary>
                      {j.agent} · {j.state} · attempt {j.attempts}
                    </summary>
                    <p>{j.reason}</p>
                    <pre className="ops-pre">
                      {JSON.stringify(j.result, null, 2)}
                    </pre>
                  </details>
                ))}
              </section>
            </>
          )}
          {section === "Accounts & channels" && (
            <>
              <section className="nexus-card">
                <h3>Free-only account inventory</h3>
                <p>
                  Record official pricing and delegated-registration evidence.
                  Uncertain pricing, trials and payment requirements block
                  provisioning. No live registration adapter is configured.
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    command({
                      op: "account.save",
                      platform: f.get("platform"),
                      url: f.get("url"),
                      pricingEvidence: f.get("evidence"),
                      free: f.has("free"),
                      noTrial: f.has("noTrial"),
                      noPayment: f.has("noPayment"),
                      permitted: f.has("permitted"),
                    });
                  }}
                >
                  <label>
                    Platform identifier
                    <input name="platform" required pattern="[a-zA-Z0-9_-]+" />
                  </label>
                  <label>
                    Official signup URL
                    <input name="url" type="url" required />
                  </label>
                  <label>
                    Pricing and permission evidence
                    <textarea name="evidence" required />
                  </label>
                  {[
                    ["free", "Verified genuinely free"],
                    ["noTrial", "No expiring or auto-renewing trial"],
                    ["noPayment", "No payment method required"],
                    ["permitted", "Delegated registration is permitted"],
                  ].map(([k, n]) => (
                    <label className="business-check" key={k}>
                      <input type="checkbox" name={k} />
                      {n}
                    </label>
                  ))}
                  <div className="nexus-actions">
                    <button disabled={locked}>Save platform evaluation</button>
                  </div>
                </form>
                {data.accounts.map((a: any) => (
                  <article key={a.id}>
                    <h4>
                      {a.id} · {a.status}
                    </h4>
                    <p>{a.reason || "Evidence awaiting evaluation"}</p>
                    <a href={a.url} target="_blank" rel="noreferrer">
                      Open official account page
                    </a>
                    <AccountReceipt
                      account={a}
                      refs={data.credentialRefs}
                      locked={locked}
                      command={command}
                    />
                    <div className="nexus-actions">
                      <button
                        disabled={locked}
                        onClick={() =>
                          run(
                            data.agents.find((w: any) => w.id === "accounts"),
                            { platform: a.id },
                          )
                        }
                      >
                        Evaluate free eligibility
                      </button>
                    </div>
                  </article>
                ))}
              </section>
              <section className="nexus-card">
                <h3>Channel capability registry</h3>
                {data.channels.map((c: any) => (
                  <article key={c.id}>
                    <h4>
                      {c.name} · {c.status}
                    </h4>
                    <p>{c.reason}</p>
                  </article>
                ))}
              </section>
            </>
          )}
          {section === "Desktop" && (
            <section className="nexus-card">
              <h3>Local browser companion</h3>
              <p>
                Visible isolated business browser only. Each command requires
                exact Controller approval and local session permission. Escape
                in its window stops control. OS mouse/keyboard control,
                registration, posting, messaging and sensitive submissions
                require separate supported integrations.
              </p>
              {data.desktop.map((s: any) => (
                <article key={s.id}>
                  <h4>
                    {s.revoked
                      ? "Revoked"
                      : s.expires < Date.now() ||
                          Date.now() - s.lastActivity > 300000
                        ? "Offline / expired"
                        : "Local session permitted"}
                  </h4>
                  <p>
                    {s.id} · {s.scope}
                  </p>
                  <div className="nexus-actions">
                    <button
                      disabled={locked || s.revoked}
                      onClick={() =>
                        command({ op: "desktop.revoke", id: s.id })
                      }
                    >
                      Revoke companion
                    </button>
                  </div>
                </article>
              ))}
              {!data.desktop.length && (
                <p>
                  No local companion connected. See the operator runbook for
                  local opt-in startup.
                </p>
              )}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  run(
                    data.agents.find((a: any) => a.id === "desktop"),
                    {
                      session: f.get("session"),
                      command: {
                        type: f.get("type"),
                        url: f.get("url"),
                        label: f.get("label"),
                        value: f.get("value"),
                      },
                    },
                  );
                }}
              >
                <label>
                  Session
                  <select name="session" required>
                    {data.desktop
                      .filter((s: any) => !s.revoked)
                      .map((s: any) => (
                        <option key={s.id}>{s.id}</option>
                      ))}
                  </select>
                </label>
                <label>
                  Action
                  <select name="type">
                    {["navigate", "click", "fill", "press"].map((a) => (
                      <option key={a}>{a}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Exact HTTPS page URL
                  <input name="url" type="url" required />
                </label>
                <label>
                  Accessible link or field label
                  <input name="label" maxLength={120} />
                </label>
                <label>
                  Field value or permitted key
                  <input name="value" maxLength={2000} />
                </label>
                <div className="nexus-actions">
                  <button
                    disabled={
                      locked || !data.desktop.some((s: any) => !s.revoked)
                    }
                  >
                    Request exact browser action
                  </button>
                </div>
              </form>
            </section>
          )}
          {section === "Company settings" && profile && (
            <section className="nexus-card">
              <h3>Company facts, territory and policy</h3>
              <p>
                Only use verified facts and services. Saving invalidates
                outstanding approvals. Discretionary spending is fixed at $0.
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  command({ ...profile, op: "profile.save" });
                }}
              >
                {[
                  ["name", "Company name"],
                  ["mailbox", "Business mailbox"],
                  ["website", "Official website"],
                  ["territory", "Serviceable territory"],
                  ["services", "Approved services"],
                  ["facts", "Verified company facts"],
                ].map(([k, n]) => (
                  <label key={k}>
                    {n}
                    <textarea
                      value={profile[k]}
                      maxLength={k === "facts" ? 2000 : 1000}
                      onChange={(e) =>
                        setProfile({ ...profile, [k]: e.target.value })
                      }
                    />
                  </label>
                ))}
                <label>
                  Environment
                  <select
                    value={profile.environment}
                    onChange={(e) =>
                      setProfile({ ...profile, environment: e.target.value })
                    }
                  >
                    {["test", "staging", "production"].map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Exact allowed domains (one per line)
                  <textarea
                    value={profile.domains.join("\n")}
                    onChange={(e) =>
                      setProfile({
                        ...profile,
                        domains: e.target.value
                          .split("\n")
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                  />
                </label>
                {[
                  "summary",
                  "research",
                  "score",
                  "draft",
                  "import",
                  "account",
                  "handoff",
                  "desktop",
                ].map((a) => (
                  <label className="business-check" key={a}>
                    <input
                      type="checkbox"
                      checked={profile.allowedActions.includes(a)}
                      onChange={(e) =>
                        setProfile({
                          ...profile,
                          allowedActions: e.target.checked
                            ? [...profile.allowedActions, a]
                            : profile.allowedActions.filter(
                                (v: string) => v !== a,
                              ),
                        })
                      }
                    />
                    {a}
                  </label>
                ))}
                <fieldset>
                  <legend>Qualification weights (total 100)</legend>
                  {Object.keys(profile.weights).map((k) => (
                    <label key={k}>
                      {k}
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={profile.weights[k]}
                        onChange={(e) =>
                          setProfile({
                            ...profile,
                            weights: {
                              ...profile.weights,
                              [k]: Number(e.target.value),
                            },
                          })
                        }
                      />
                    </label>
                  ))}
                </fieldset>
                <div className="nexus-actions">
                  <button disabled={locked}>
                    Save reviewed company policy
                  </button>
                </div>
              </form>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  command({
                    op: "credential.save",
                    ref: f.get("ref"),
                    generate: true,
                  });
                }}
              >
                <h4>Encrypted credential reference</h4>
                <p>
                  Available references:{" "}
                  {data.credentialRefs.join(", ") || "none"}
                </p>
                <p>
                  Generate a strong password in the private local vault. Only
                  the reference is returned; no password enters the chat or
                  activity feed.
                </p>
                <label>
                  Credential reference
                  <input name="ref" required pattern="[a-zA-Z0-9_-]+" />
                </label>
                <div className="nexus-actions">
                  <button disabled={locked}>Generate vaulted password</button>
                </div>
              </form>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  command({
                    op: "tenant.create",
                    id: f.get("id"),
                    name: f.get("name"),
                  });
                }}
              >
                <h4>Add an isolated company</h4>
                <label>
                  Company identifier
                  <input name="id" required pattern="[a-zA-Z0-9_-]+" />
                </label>
                <label>
                  Company display name
                  <input name="name" required />
                </label>
                <div className="nexus-actions">
                  <button disabled={locked}>Create company records</button>
                </div>
              </form>
            </section>
          )}
        </>
      )}
    </section>
  );
}
function Lead({ lead: l, locked, onSave, agents, run }: any) {
  const [draft, setDraft] = useState(l);
  return (
    <section className="nexus-card">
      <h3>
        {l.name} · {l.score} / {l.priority}
      </h3>
      <p>
        {l.source} · {l.address || "Address not supplied"} ·{" "}
        {l.email || "Email not supplied"}
      </p>
      <p>
        {l.suppressed
          ? "Opted out"
          : l.responded
            ? "Responded — follow-up stopped"
            : "No response recorded"}
      </p>
      <label>
        Conversation owner
        <input
          value={draft.owner}
          onChange={(e) => setDraft({ ...draft, owner: e.target.value })}
          maxLength={100}
        />
      </label>
      <label>
        Pipeline stage
        <select
          value={draft.stage}
          onChange={(e) => setDraft({ ...draft, stage: e.target.value })}
        >
          {[
            "captured",
            "verified",
            "qualified",
            "estimate",
            "appointment",
            "won",
            "lost",
            "handoff",
          ].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      {[
        ["intent", "Explicit purchase intent"],
        ["local", "Inside serviceable territory"],
        ["fit", "Verified service fit"],
        ["potential", "Luxury / multi-property / recurring potential"],
        ["quality", "Recent and verified source"],
      ].map(([k, n]) => (
        <label className="business-check" key={k}>
          <input
            type="checkbox"
            checked={draft.facts[k]}
            onChange={(e) =>
              setDraft({
                ...draft,
                facts: { ...draft.facts, [k]: e.target.checked },
              })
            }
          />
          {n}
        </label>
      ))}
      <label className="business-check">
        <input
          type="checkbox"
          checked={draft.optIn}
          onChange={(e) => setDraft({ ...draft, optIn: e.target.checked })}
        />
        Verified opt-in recorded
      </label>
      <div className="nexus-actions">
        <button
          disabled={locked}
          onClick={() => onSave({ ...draft, op: "lead.save" })}
        >
          Save qualification
        </button>
        <button
          disabled={locked || l.suppressed}
          onClick={() => onSave({ op: "lead.suppress", id: l.id })}
        >
          Record opt-out
        </button>
        <button
          disabled={locked || l.suppressed}
          onClick={() =>
            run(
              agents.find((a: any) => a.id === "communications"),
              { leadId: l.id },
            )
          }
        >
          Queue individualized draft
        </button>
        <button
          disabled={locked || l.stage !== "won"}
          onClick={() =>
            run(
              agents.find((a: any) => a.id === "handoff"),
              { leadId: l.id },
            )
          }
        >
          Prepare Service Pro handoff
        </button>
      </div>
    </section>
  );
}

function AccountReceipt({ account: a, refs, locked, command }: any) {
  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          command({
            op: "account.receipt",
            id: a.id,
            status: f.get("status"),
            receipt: f.get("receipt"),
          });
        }}
      >
        <label>
          Owner-reported account status
          <select name="status">
            {[
              "created-owner-reported",
              "verification-required",
              "security-challenge",
              "revoked",
            ].map((status) => (
              <option key={status}>{status}</option>
            ))}
          </select>
        </label>
        <label>
          Receipt reference (no secrets)
          <input name="receipt" required maxLength={1000} />
        </label>
        <div className="nexus-actions">
          <button disabled={locked}>Record owner receipt</button>
        </div>
      </form>
      <p>{a.receipt || "No receipt recorded"}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          command({ op: "account.credential", id: a.id, ref: f.get("ref") });
        }}
      >
        <label>
          Credential reference
          <select name="ref" required>
            {refs.map((ref: string) => (
              <option key={ref}>{ref}</option>
            ))}
          </select>
        </label>
        <div className="nexus-actions">
          <button disabled={locked || !refs.length}>
            Bind account credential reference
          </button>
        </div>
      </form>
    </>
  );
}
