import { OpsError, email, hash, id, text } from "./csv.mjs";

export const acquisitionAgent = [
  "client-acquisition", "Client acquisition", "Sales & Client Acquisition", "summary",
];
// Registry metadata contains no customer records, credentials, or live-status claims.
export const acquisitionNode = {
  id: acquisitionAgent[0], label: acquisitionAgent[1], parent: "sales",
  color: "#34d6ad", surfaces: ["core", "galaxy", "graph", "wallpaper"],
  statusSource: "operations.agents", capability: "summary",
};
const stopStages = new Set(["won", "lost", "handoff"]);
const day = 86400000;
const fail = (message) => { throw new OpsError(409, message); };
export const segments = {
  residential: ["residential cleaning", "location and preferred cleaning frequency"],
  hospitality: ["vacation rental turnover", "property location and turnover cadence"],
  commercial: ["commercial cleaning", "site size and required cleaning schedule"],
  marine: ["marine interior cleaning", "vessel type and preferred service window"],
  aviation: ["passenger cabin cleaning", "cabin type and preferred service window"],
  landscape: ["lawn and landscape care", "property location and service frequency"],
  laundry: ["linen and laundry service", "linen volume and collection schedule"],
  technology: ["service management software", "current workflow and number of team members"],
  cohosting: ["vacation rental co-hosting", "property location and management needs"],
};

function publicSource(value) {
  let u;
  try { u = new URL(text(value, 1000)); } catch { fail("A public source URL is required."); }
  if (u.protocol !== "https:" || u.username || u.password || !u.hostname.includes("."))
    fail("Use a public HTTPS business source.");
  return u.href;
}
function eligible(store, tenant, lead) {
  if (!lead.email || lead.mergedInto || lead.responded || stopStages.has(lead.stage) ||
      store.suppressed(tenant, lead)) return false;
  // A contact's opt-out and active acquisition thread apply across the portfolio.
  for (const other of store.tenants()) {
    if (other.id === tenant) continue;
    if (store.get(other.id, "suppression", hash(lead.email))) return false;
    for (const candidate of store.list(other.id, "lead")) {
      if (candidate.email !== lead.email || candidate.mergedInto) continue;
      if (store.list(other.id, "conversation").some(c => c.leadId === candidate.id) ||
          store.get(other.id, "acquisition-thread", candidate.id)) return false;
    }
  }
  return true;
}
export function discoveryPlan(profile) {
  if (!profile.territory || !profile.services) return [];
  // Only query the operator-confirmed service scope; no pre-launch offer is asserted.
  return profile.services.split(/[,;\n]+/).map(s => s.trim()).filter(Boolean).slice(0, 12)
    .map(offer => {
      const name = offer.toLowerCase();
      const target = /vacation|turnover|co.?host|hospitality/.test(name) ? "vacation rental property managers host businesses"
        : /marine|yacht|boat/.test(name) ? "yacht charter marina companies"
        : /aviation|cabin|jet/.test(name) ? "private aviation charter operators"
        : /software/.test(name) ? "cleaning service property management companies"
        : /commercial/.test(name) ? "commercial property management office facilities"
        : /laundry|linen/.test(name) ? "vacation rental hospitality property managers"
        : /residential|landscap|lawn/.test(name) ? "property management residential communities"
        : "local prospective business clients";
      return {
      offer, query: `${target} ${profile.territory} business contact`.slice(0,350),
      sourceTypes: ["official business websites", "public business directories", "inbound inquiries"],
      state: "research-required",
    }; });
}
// Uses the existing optional, local SearXNG provider. Search snippets are
// candidates only; no contact address, qualification or relationship is inferred.
export async function discoverCandidates(profile, options = {}) {
  const env = options.env ?? process.env;
  if (env.NEXUS_ACQUISITION_SEARCH !== "enabled" || !env.GW_NEXUS_SEARXNG_PORT)
    return { state: "configuration-required", candidates: [] };
  const port = Number(env.GW_NEXUS_SEARXNG_PORT);
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    return { state: "invalid-provider-configuration", candidates: [] };
  const fullPlan = discoveryPlan(profile);
  const offset = Number.isSafeInteger(options.offset) && fullPlan.length ? Math.max(0,options.offset)%fullPlan.length : 0;
  const plan = [...fullPlan.slice(offset),...fullPlan.slice(0,offset)].slice(0, Math.min(4, options.limit ?? 4));
  const candidates = [], seen = new Set();
  let failures = 0;
  for (const entry of plan) {
    try {
      const url = new URL(`http://127.0.0.1:${port}/search`);
      url.search = new URLSearchParams({q: entry.query, format:"json"});
      const response = await (options.fetch ?? fetch)(url, {redirect:"error",signal:AbortSignal.timeout(8000)});
      if (!response.ok || !response.body) throw Error("Search unavailable");
      const reader = response.body.getReader();
      const chunks = []; let length = 0;
      while (true) {
        const {done,value} = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > 500000) { await reader.cancel(); throw Error("Oversized search result"); }
        chunks.push(Buffer.from(value));
      }
      const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if (!Array.isArray(data.results)) throw Error("Invalid result");
      for (const row of data.results.slice(0,8)) {
        if (!row || typeof row.title !== "string" || typeof row.content !== "string") continue;
        let sourceUrl;
        try { sourceUrl = publicSource(row.url); } catch { continue; }
        if (seen.has(sourceUrl)) continue;
        seen.add(sourceUrl);
        candidates.push({ offer: entry.offer, title: row.title.slice(0,200),
          snippet: row.content.slice(0,500), sourceUrl, state:"unverified-search-candidate",
          discoveredAt: new Date().toISOString() });
      }
    } catch { failures++; }
  }
  return { state: failures === plan.length && failures > 0 ? "unavailable" : failures ? "partial" :
    plan.length ? "candidate-results" : "profile-required", candidates };
}
export function observeProspects(store, tenant, payload, actor) {
  store.assertRunning(tenant);
  const profile = store.tenant(tenant);
  if (!profile.services || !profile.territory) fail("Confirm service scope and territory first.");
  if (!Array.isArray(payload.records) || !payload.records.length || payload.records.length > 100)
    fail("Provide 1–100 reviewed business-source records.");
  const allowedOffers = profile.services.split(/[,;\n]+/).map(x => x.trim().toLowerCase());
  const results = [];
  for (const row of payload.records) {
    if (!Object.hasOwn(segments, row.segment)) fail("Unknown client segment.");
    const offer = text(row.offer, 160);
    if (!allowedOffers.includes(offer.toLowerCase())) fail("Offer is not in the approved service scope.");
    const contact = email(row.email);
    if (!contact || row.businessContactConfirmed !== true)
      fail("Use a reviewed public business-inquiry contact.");
    const sourceUrl = publicSource(row.sourceUrl);
    const detail = text(row.detail, 350);
    const name = text(row.name, 160);
    const location = text(row.location, 200);
    // The input is review evidence, not an independently verified web fetch.
    const captured = store.newLead(tenant, {
      name, email: contact, address: location, source: "Reviewed business research", sourceUrl,
    }, actor);
    const l = captured.lead;
    if (l.email !== contact) fail("Resolve the duplicate contact before adding evidence.");
    const existing = store.get(tenant, "acquisition-evidence", l.id);
    if (!existing) {
      store.put(tenant, "acquisition-evidence", l.id, {
        leadId: l.id, segment: row.segment, offer, detail, sourceUrl,
        location, contact, reviewedBy: actor, observedAt: new Date().toISOString(),
      });
      store.audit(tenant, actor, "acquisition.evidence-reviewed", l.id);
    }
    results.push({ leadId: l.id, duplicate: captured.duplicate });
  }
  return results;
}
export function tailoredInitial(store, tenant, lead, profile) {
  const e = store.get(tenant, "acquisition-evidence", lead.id);
  if (!e) return null; // Preserve the legacy draft path.
  if (!eligible(store, tenant, lead)) fail("Contact is already engaged or suppressed.");
  if (!profile.mailbox || !profile.services.split(/[,;\n]+/).some(s => s.trim().toLowerCase() === e.offer.toLowerCase()))
    fail("Confirm the sender mailbox and current offer.");
  const question = segments[e.segment][1];
  return {
    subject: `${e.offer} — ${lead.name}`,
    body: `Hello ${lead.name},\n\nI’m reaching out from ${profile.name} about ${e.offer}. Your public business information mentions ${e.detail}. If this service is relevant to your operations, could we discuss ${question}?\n\n${profile.name}\n${profile.mailbox}\nIf you prefer not to receive further outreach, please reply and let us know.`,
    sourceUrl: e.sourceUrl,
    delivery: "draft-only",
  };
}
export function recordReceipt(store, tenant, payload, actor) {
  store.assertRunning(tenant);
  const lead = store.lead(tenant, id(payload.leadId));
  const conversation = store.list(tenant, "conversation").find(c => c.leadId === lead.id);
  if (!store.get(tenant, "acquisition-evidence", lead.id) || conversation?.delivery !== "draft-only")
    fail("Acquisition evidence and initial conversation required.");
  if (!eligible(store, tenant, lead)) fail("Contact is no longer eligible.");
  if (!["confirmed", "uncertain"].includes(payload.state)) fail("Supply the observed delivery state.");
  const receipt = text(payload.receipt, 200);
  const step = payload.step;
  if (![0, 1, 2].includes(step)) fail("Only initial plus two proposed follow-ups.");
  const old = store.get(tenant, "acquisition-thread", lead.id);
  if (old?.provenance === "gmail-api-receipt")
    fail("Native Gmail delivery is reconciled by the provider adapter.");
  const receiptId = hash(tenant + "\0" + receipt);
  const prior = store.get(tenant, "acquisition-receipt", receiptId);
  if (prior) {
    if (prior.leadId !== lead.id || prior.step !== step || prior.state !== payload.state)
      fail("Receipt conflicts with an existing delivery record.");
    return old;
  }
  if (old?.state === "uncertain" && (old.step !== step || payload.state !== "confirmed"))
    fail("Reconcile the uncertain delivery before proceeding.");
  if (step === 0 && conversation.status !== "approved-for-assisted-review")
    fail("Approve the initial draft for assisted review before recording delivery.");
  if (step > 0 && (!old || ((old.state !== "uncertain") && (old.step !== step - 1 || old.state !== "confirmed" || old.nextAt > Date.now() || !old.draft ||
      old.draft.approvedDigest !== hash(old.draft.body) || old.draft.profileRevision !== store.tenant(tenant).revision))))
    fail("A due follow-up draft and previous confirmed delivery are required.");
  if (old?.state === "confirmed" && old.step >= step) fail("Step has already been recorded.");
  const when = Date.now();
  const nextAt = payload.state === "confirmed" && step < 2 ? when + (step === 0 ? 4 : 6) * day : null;
  const thread = { leadId: lead.id, step, state: payload.state, receiptId, at: when, nextAt, draft: null,
    provenance: "operator-attested-external-receipt" };
  store.put(tenant, "acquisition-thread", lead.id, thread);
  store.put(tenant, "acquisition-receipt", receiptId, { leadId: lead.id, step, state: payload.state, receipt, reviewedBy: actor, at: when });
  store.audit(tenant, actor, "acquisition.receipt-recorded", lead.id);
  return thread;
}
export function approveFollowUp(store, tenant, payload, actor) {
  store.assertRunning(tenant);
  const lead = store.lead(tenant, id(payload.leadId));
  const thread = store.get(tenant, "acquisition-thread", lead.id);
  if (!eligible(store, tenant, lead) || thread?.state !== "confirmed" ||
      !thread.draft || thread.draft.step !== payload.step ||
      hash(thread.draft.body) !== payload.digest || thread.nextAt > Date.now())
    fail("Current due follow-up and exact draft review required.");
  const p = store.tenant(tenant);
  const e = store.get(tenant, "acquisition-evidence", lead.id);
  if (!p.mailbox || !e || !p.services.split(/[,;\n]+/).some(s => s.trim().toLowerCase() === e.offer.toLowerCase()))
    fail("Confirm the sender and current offer.");
  store.put(tenant, "acquisition-thread", lead.id, { ...thread,
    draft: { ...thread.draft, approvedDigest: payload.digest, profileRevision: p.revision, reviewedBy: actor } });
  store.audit(tenant, actor, "acquisition.followup-reviewed", lead.id);
}
export function acquisitionCycle(store, tenant, discovery = {state:"configuration-required",candidates:[]}) {
  const drafts = [];
  const profile = store.tenant(tenant);
  const leads = store.list(tenant, "lead");
  for (const lead of leads) {
    const thread = store.get(tenant, "acquisition-thread", lead.id);
    if (!thread || thread.state !== "confirmed" || thread.step >= 2 || !thread.nextAt ||
        thread.nextAt > Date.now() || !eligible(store, tenant, lead)) continue;
    const e = store.get(tenant, "acquisition-evidence", lead.id);
    if (!e || !profile.mailbox ||
        !profile.services.split(/[,;\n]+/).some(s => s.trim().toLowerCase() === e.offer.toLowerCase())) continue;
    const draft = thread.draft?.profileRevision === profile.revision ? thread.draft : {
      step: thread.step + 1,
      body: `Hello ${lead.name},\n\nI'm following up on our ${e.offer} message from ${profile.name}. Would it be useful to discuss ${segments[e.segment][1]}? If this isn't relevant, no further response is needed.\n\n${profile.name}\n${profile.mailbox}\nPlease reply if you prefer no further contact.`,
      requiresReview: true,
      profileRevision: profile.revision,
    };
    if (draft !== thread.draft) store.put(tenant, "acquisition-thread", lead.id, { ...thread, draft });
    drafts.push({ leadId: lead.id, ...draft });
  }
  const evidence = store.list(tenant, "acquisition-evidence");
  return {
    researchPlan: discoveryPlan(profile), discovery, reviewedProspects: evidence.length,
    followUpDrafts: drafts,
    receiptCount: store.list(tenant, "acquisition-receipt").filter(x => x.state === "confirmed").length,
    mode: "assisted-only; optional candidate search, no dispatch connector",
  };
}
export function stopAcquisition(store, tenant, leadId) {
  const thread = store.get(tenant, "acquisition-thread", leadId);
  if (thread) store.put(tenant, "acquisition-thread", leadId, {
    ...thread, state: "stopped", nextAt: null, draft: null,
  });
}
export function recordReply(store, tenant, payload, actor) {
  const lead = store.lead(tenant, id(payload.leadId));
  const e = store.get(tenant, "acquisition-evidence", lead.id);
  if (!e) fail("Acquisition evidence required.");
  const disposition = payload.disposition;
  if (!["interested", "price", "later", "declined", "opt-out", "bounce", "other"].includes(disposition))
    fail("Choose a reviewed reply disposition.");
  const event = text(payload.event, 160);
  const key = hash(lead.id + "\0" + event);
  const old = store.get(tenant, "acquisition-reply", key);
  if (old) {
    if (old.disposition !== disposition || old.message !== payload.message)
      fail("Reply event conflicts with prior review.");
    return old;
  }
  const message = text(payload.message, 4000);
  store.response(tenant, lead.id, message, event, actor);
  stopAcquisition(store, tenant, lead.id);
  const negative = ["declined", "opt-out", "bounce"].includes(disposition);
  if (negative) {
    const sid = hash(lead.email || lead.id);
    store.put(tenant, "suppression", sid, { id: sid, leadId: lead.id, at: new Date().toISOString() });
    for (const c of store.list(tenant, "conversation").filter(c => c.leadId === lead.id))
      store.put(tenant, "conversation", c.id, { ...c, followUp: false, status: "suppressed" });
  }
  const question = segments[e.segment][1];
  const replyDraft = negative ? null :
    disposition === "interested" || disposition === "price"
      ? `Thank you for getting back to us. Could you share ${question} so we can discuss the right option?`
      : disposition === "later"
        ? "Thank you for letting us know. Is there a preferred date for us to reconnect?"
        : null;
  const result = { leadId: lead.id, disposition, message, replyDraft, requiresReview: true,
    handoff: disposition === "other" || disposition === "price", automaticSend: false };
  store.put(tenant, "acquisition-reply", key, result);
  store.audit(tenant, actor, "acquisition.reply-reviewed", lead.id);
  return result;
}
