"use client";
import Link from "next/link";
import { useState } from "react";
import { enterpriseDepartments, groupVentureDesks, summarizeEnterprise, type Operations } from "@/lib/venture-operations";
import styles from "./enterprise-command.module.css";

const tabs = ["Overview", "Departments", "Finance", "Governance", "Growth", "Technology", "AI & integrations"] as const;
const subsidiaries = [
  ["Technologies", "Product development, integrations and release gates"],
  ["Mobile Laundry", "Capacity, linen inventory and service routes"],
  ["Lawn & Landscape", "Property services, crews and recurring contracts"],
  ["Aviation", "Ground-service readiness and operating controls"],
  ["Security Operations", "Assignments, credentials and readiness"],
] as const;

export default function EnterpriseCommand({ data, today, onSelect, canCreate, onCreate, onReview }: {
  data: Operations | null;
  today: string;
  onSelect: (venture: string) => void;
  canCreate: boolean;
  onCreate: (category: string) => void;
  onReview: (category: string) => void;
}) {
  const [tab, setTab] = useState<(typeof tabs)[number]>("Overview");
  const summary = data ? summarizeEnterprise(data, today) : null;
  const review = (category: string) => summary?.records.filter(
    (record) => record.venture === groupVentureDesks[0] && record.category === category,
  ).length;
  const groupCards = [
    ["Open records", summary?.open],
    ["Blocked", summary?.blocked],
    ["Overdue (Eastern)", summary?.overdue],
    ["Review items", summary?.reviews],
  ] as const;
  const reviewCard = (category: string, title: string, description: string) => (
    <article className={styles.card} key={category}>
      <h4>{title}</h4>
      <p>{description}</p>
      <strong>{review(category) ?? "—"} open review records</strong>
      <div className={"nexus-actions " + styles.actions}>
        <button type="button" disabled={!data} onClick={() => onReview(category)}>Review {title}</button>
        <button type="button" disabled={!canCreate} onClick={() => onCreate(category)}>New {title} record</button>
      </div>
    </article>
  );
  return (
    <section className={styles.command} aria-label="Enterprise command center">
      <header>
        <p className={styles.kicker}>NEXUS / ENTERPRISE COMMAND</p>
        <h3>Executive command center</h3>
        <p>Holding company oversight · six independent subsidiary desks · private planning records</p>
        <p className={styles.notice}>{data ? "Source: loaded private venture records, revision " + data.revision + ". Not a live financial ledger or verified operating status." : "Load venture records above to see saved private information. No records have been loaded."}</p>
      </header>
      <nav className={styles.tabs} aria-label="Executive sections">
        {tabs.map((name) => <button type="button" key={name} aria-pressed={tab === name} onClick={() => setTab(name)}>{name}</button>)}
      </nav>
      <section aria-label={tab + " section"}>
        {tab === "Overview" && <>
          <h3>Executive briefing</h3>
          <div className={styles.grid}>{groupCards.map(([label, value]) => <article key={label} className={styles.card}><small>{label}</small><strong className={styles.number}>{value ?? "—"}</strong></article>)}</div>
          <p>Counts cover the holding and saved subsidiary venture records only. Co-hosting customer jobs and incubator records are excluded; finance and launch status are not inferred.</p>
          <h3>Group portfolio</h3>
          <div className={styles.grid} aria-label="Group portfolio overview">
            <Link className={styles.card} href="/nexus?section=cohosting"><h4>Co-hosting</h4><strong>Customer operations</strong><p>Intake, estimates and jobs. Separate business records.</p></Link>
            {subsidiaries.map(([venture, description]) => <button type="button" key={venture} className={styles.card} onClick={() => onSelect(venture)}><h4>{venture}</h4><strong>{summary ? summary.records.filter((r) => r.venture === venture).length + " open records" : "Not loaded"}</strong><p>{description}</p><small>Operating desk · launch status unverified</small></button>)}
          </div>
          <div className={"nexus-actions " + styles.actions}><button type="button" onClick={() => onSelect("Future Ventures")}>Open separate venture incubator</button></div>
          <h3>Priority exceptions</h3>
          {!summary ? <p>No private records loaded.</p> : (() => {
            const exceptions = summary.records.filter((r) => r.status === "Blocked" || (r.due && r.due < today))
              .sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999")).slice(0, 8);
            return exceptions.length ? <ul className={styles.exceptions}>{exceptions.map((r) => <li key={r.id}><button type="button" onClick={() => onSelect(r.venture)}>{r.venture}</button> <strong>{r.title}</strong> · {r.status} · {r.due || "No due date"}</li>)}</ul> : <p>No blocked or overdue items in the loaded venture records.</p>;
          })()}
        </>}
        {tab === "Departments" && <><h3>Executive departments</h3><p>Organize oversight by responsibility. These are human-reviewed work queues, not active autonomous agents.</p><div className={styles.grid}>{enterpriseDepartments.map(([title, category, description]) => reviewCard(category, title, description))}</div></>}
        {tab === "Finance" && <><h3>Finance & treasury</h3><div className={styles.grid}>{["Revenue", "Cash available", "Net profit", "Receivables", "Liabilities", "Intercompany balances"].map((label) => <article key={label} className={styles.card}><small>{label}</small><strong className={styles.number}>—</strong><p>Ledger not connected</p></article>)}</div><p>Maintain separate entity books, accounts and documented intercompany charges. Consolidated financial results require reconciled source data and elimination of internal transactions.</p><div className={styles.grid}>{reviewCard("Finance review", "Financial review", "Record a budget, cash-flow, capital or reconciliation review.")}{reviewCard("Investor review", "Funding review", "Track funding evidence and investment decisions.")}</div></>}
        {tab === "Governance" && <><h3>Corporate governance & review center</h3><p>{summary ? summary.governance + " open governance-related review records" : "Review records not loaded"}. The manager-managed structure requires documented routine authority and joint approval of reserved major decisions. This controller session is not individual owner authentication or proof of approval.</p><div className={styles.grid}>{reviewCard("Governance decision", "Corporate decision", "Document the proposed decision, responsible lead and references to required owner approvals.")}{reviewCard("Compliance review", "Compliance", "Track records, filing deadlines, insurance, licenses and agreement reviews.")}{reviewCard("Risk review", "Risk", "Identify and assign follow-up for corporate risks.")}{reviewCard("Shared resource", "Intercompany agreement", "Review shared services, responsibility and cost allocation.")}</div><p className={styles.notice}>No bank transfers, signatures, spending, filings or legal authorizations are executed. Completion is a manual review status, not a dual-owner approval.</p></>}
        {tab === "Growth" && <><h3>Growth & expansion</h3><div className={styles.grid}>{reviewCard("Entity readiness", "Launch readiness", "Demand, funding, capacity, legal requirements and owner review.")}{reviewCard("Sales review", "Sales", "Pipeline and follow-up opportunities.")}{reviewCard("Marketing review", "Marketing", "Campaign and customer acquisition review.")}</div></>}
        {tab === "Technology" && <><h3>Technology oversight</h3><div className={styles.grid}>{reviewCard("Technology review", "Technology", "Review product milestones, security, release evidence and integration readiness.")}<article className={styles.card}><h4>Independent products</h4><p>Mission Control is the flagship. Service Pro operates independently with optional integration. Automotive and Sports remain separate R&amp;D tracks.</p><div className={"nexus-actions " + styles.actions}><button type="button" onClick={() => onSelect("Technologies")}>Open Technologies desk</button></div></article></div></>}
        {tab === "AI & integrations" && <><h3>NEXUS intelligence & authority</h3><div className={styles.grid}>{[["Monitor", "Read authorized information and identify exceptions."],["Recommend", "Analyze evidence and propose improvements."],["Prepare", "Draft work for human review."],["Execute", "Disabled for this enterprise workspace; future execution needs verified authorization, scoped permissions and audit evidence."]].map(([title, desc]) => <article className={styles.card} key={title}><h4>{title}</h4><p>{desc}</p></article>)}</div><p>Live ledger connections, automated cross-company execution and distinct owner sign-in are not implemented here. Existing private operating records are available to the authorized Nexus knowledge search.</p><Link href="/nexus">Open existing NEXUS assistant and integrations</Link></>}
      </section>
    </section>
  );
}
