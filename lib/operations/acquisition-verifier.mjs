import { fetchBrowserRead } from "./bridge.mjs";
import { normalize } from "./csv.mjs";
import { isIP } from "node:net";

// This module only reads explicitly allowlisted public business sites. Search
// snippets never count as proof; a role mailbox is not proof of consent, need,
// inbox ownership or deliverability. There is no send or contact-form action.
const MAX_HTML = 1_000_000;
const maximumCandidates = 2;
const roleAddresses = new Set([
  "business", "contact", "info", "inquiries", "enquiries", "office",
  "sales", "bookings", "booking", "reservations", "leasing",
  "partnerships", "charter", "management", "operations", "hello",
]);
const forbiddenPlatforms = [
  "facebook.com", "messenger.com", "instagram.com", "threads.net", "threads.com",
  "x.com", "twitter.com", "nextdoor.com", "linkedin.com", "reddit.com",
  "airbnb.com", "vrbo.com", "google.com", "yelp.com", "angi.com",
  "thumbtack.com", "bark.com", "neighbor.com",
];
const targets = [
  ["cohosting", /\b(?:co[ -]?host(?:ing)?|property management services?)\b/i, /\b(?:vacation rentals?|short[ -]term rentals?|holiday rentals?|rental properties)\b/i],
  ["hospitality", /\b(?:vacation rentals?|turnovers?|hospitality|guest services?)\b/i, /\b(?:vacation rentals?|short[ -]term rentals?|property managers?|property management|hospitality properties|boutique hotels?|resorts?)\b/i],
  ["marine", /\b(?:marine|yachts?|boats?)\b/i, /\b(?:yacht charters?|boat charters?|marinas?|yacht management|charter fleets?)\b/i],
  ["aviation", /\b(?:aviation|aircraft|passenger cabins?|private jets?)\b/i, /\b(?:private jets?|air charter|private aviation|charter aircraft|aircraft management)\b/i],
  ["technology", /\b(?:software|nexus|service management)\b/i, /\b(?:cleaning services?|property management|vacation rentals?|housekeeping services?|turnover services?)\b/i],
  ["commercial", /\b(?:commercial|office|facility)\b/i, /\b(?:commercial property|commercial properties|commercial real estate|office buildings?|facility management|business parks?)\b/i],
  ["laundry", /\b(?:laundry|linen)\b/i, /\b(?:vacation rentals?|property management|hotel|resorts?|hospitality)\b/i],
  ["landscape", /\b(?:landscap\w*|lawn|grounds)\b/i, /\b(?:hoa|homeowners associations?|residential communities|property management|commercial properties)\b/i],
  ["residential", /\b(?:residential|house cleaning|home cleaning)\b/i, /\b(?:residential communities|residential property management|rental properties|homeowners associations?)\b/i],
];
const reject = reason => ({state:"not-verified", reason});
const clean = s => String(s ?? "").replace(/\s+/g, " ").trim();
function entities(s) {
  return String(s).replace(/&(?:#(\d+)|#x([\da-f]+)|amp|lt|gt|quot|apos|nbsp);/gi, (m,d,h) => {
    if (d || h) {
      const n = Number.parseInt(d ?? h, d ? 10 : 16);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    }
    return {"&amp;":"&","&lt;":"<","&gt;":">","&quot;":'"',"&apos;":"'","&nbsp;":" "}[m.toLowerCase()] ?? m;
  });
}
function stripMarkup(html) {
  return clean(entities(html.replace(/<[^>]+>/g, " ")));
}
function visibleMarkup(html) {
  // No JS, external styles, subresources, redirects or decoded HTML are
  // executed. Ignore standard hidden/non-content tags and obvious inline
  // hiding. This intentionally is not a full browser visibility guarantee.
  return html.replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|template|noscript|svg|iframe|head)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<([a-z][\w:-]*)\b[^>]*(?:\bhidden\s*(?:=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?|\baria-hidden\s*=\s*["']?true|\bstyle\s*=\s*["'][^"']*(?:display\s*:\s*none|visibility\s*:\s*hidden))[^>]*>[\s\S]*?<\/\1\s*>/gi, " ");
}
function attr(tag,name) {
  const escaped = name.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, "\\$&");
  const match = new RegExp(`(?:^|\\s)${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return match ? entities(match[1] ?? match[2] ?? match[3]) : "";
}
function businessName(html, markup) {
  let name = "";
  const head = (/<head\b[^>]*>([\s\S]*?)<\/head\s*>/i.exec(html)?.[1] ?? "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ");
  for (const match of head.matchAll(/<meta\b[^>]*>/gi)) {
    if (attr(match[0],"property").toLowerCase() === "og:site_name") {
      name = clean(attr(match[0],"content"));
      break;
    }
  }
  if (!name) {
    const title = stripMarkup(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(head)?.[1] ?? "");
    const parts = title.split(/\s+\|\s+|\s+[–—-]\s+/).map(clean).filter(Boolean);
    const generic = /^(?:home|contact(?: us)?|about(?: us)?|welcome|welcome to|services|book now|page not found|website)$/i;
    const nonGeneric = parts.filter(p => !generic.test(p));
    // Use a single explicit source name only; avoid guessing which clause is
    // the organization versus search-optimized descriptive text.
    if (nonGeneric.length === 1) name = nonGeneric[0];
    else {
      const heading = stripMarkup(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/i.exec(markup)?.[1] ?? "");
      if (heading && !generic.test(heading) && nonGeneric.includes(heading)) name = heading;
    }
  }
  if (!name || name.length > 160 || /[<>@\r\n]/.test(name) ||
    !/[\p{L}]{2}/u.test(name) || /^(?:contact us|home|services|page not found)$/i.test(name)) return "";
  return name;
}
function visibleRoleMailbox(markup, host) {
  const companyDomain = host.startsWith("www.") ? host.slice(4) : host;
  const addresses = new Set();
  function accept(value) {
    const a = clean(value).toLowerCase();
    const match = /^([a-z]+)@([a-z0-9.-]+\.[a-z]{2,})$/.exec(a);
    if (match && roleAddresses.has(match[1]) && match[2] === companyDomain) addresses.add(a);
  }
  for (const match of markup.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)) {
    const href = attr(match[1], "href");
    const label = stripMarkup(match[2]);
    if (!/^mailto:/i.test(href) || !label) continue;
    const mailbox = href.slice(7);
    // Never parse recipient lists, query parameters, form endpoints, encoded
    // addresses or contact identifiers.
    if (/[?&#,%:;\s]/.test(mailbox)) continue;
    if (label.toLowerCase() === mailbox.toLowerCase() ||
      /\b(?:email (?:us|sales|our team)|contact us|business inquir(?:y|ies)|general inquir(?:y|ies)|sales inquir(?:y|ies)|email|inquiries|enquiries)\b/i.test(label)) {
      accept(mailbox);
    }
  }
  // A printed inquiry address is also acceptable when explicitly labelled in
  // the visible text. No general email-pattern harvesting.
  const prose = stripMarkup(markup);
  for (const match of prose.matchAll(/\b(?:business inquiries|general inquiries|sales inquiries|contact us|email us|business email)\s*[:–—-]?\s*([a-z]+@[a-z0-9.-]+\.[a-z]{2,})\b/gi))
    accept(match[1]);
  // Multiple different role inboxes are ambiguous without operator selection.
  return addresses.size === 1 ? [...addresses][0] : "";
}
function withinTerritory(prose, territory, approvedAreas) {
  const configured = String(territory ?? "").split(/[,;/\n]|\s+and\s+/i).map(clean).filter(Boolean);
  const scope = Array.isArray(approvedAreas)
    ? approvedAreas.map(clean).filter(v => configured.some(c => normalize(c) === normalize(v)))
    : configured;
  const body = normalize(prose);
  for (const place of scope) {
    const needle = normalize(place);
    // Broad standalone geopolitical qualifiers and short abbreviations do not
    // independently establish a match with a configured local service area.
    if (needle.length < 5 || /^(?:florida|united states|usa|america|nationwide|worldwide)$/i.test(needle)) continue;
    const i = (" " + body + " ").indexOf(" " + needle + " ");
    if (i < 0) continue;
    const previous = body.slice(Math.max(0, i-55), i);
    const next = body.slice(i + needle.length, i + needle.length + 35);
    if (/\b(?:not|never|except|no longer|outside)\b[^.]{0,48}$/.test(previous) ||
        /^\s*(?:not|excluded|excepted)\b/.test(next)) continue;
    // The locality must appear in a location/service context, not simply in a
    // keyword list, search-result snippet, or somewhere in unrelated prose.
    if (/\b(?:located|based|serving|serves|service area|address|office|headquarters|operates|operation|in|near)\b/.test(previous) ||
      /^\s*(?:fl|florida|\d{5})\b/.test(next)) return place;
  }
  return "";
}
function candidateScope(profile, candidate) {
  if (!profile || !candidate || typeof candidate.offer !== "string") return null;
  const offers = String(profile.services ?? "").split(/[,;\n]+/).map(clean);
  const offer = offers.find(o => o.toLowerCase() === candidate.offer.trim().toLowerCase());
  const target = offer && targets.find(([, test]) => test.test(offer));
  if (!target || !profile.territory) return null;
  let source;
  try { source = new URL(candidate.sourceUrl); } catch { return null; }
  const domains = Array.isArray(profile.domains) ? profile.domains : [];
  if (source.protocol !== "https:" || (source.port && source.port !== "443") ||
      source.username || source.password || isIP(source.hostname) ||
      !domains.includes(source.hostname) || source.search || source.hash ||
      forbiddenPlatforms.some(h => source.hostname === h || source.hostname.endsWith("." + h))) return null;
  return { offer, target, source };
}

/**
 * Verify one candidate with the public HTML itself. Use options.fetchRead only
 * for deterministic fixtures; production uses the DNS-pinned bridge GET.
 * The caller decides whether its policy permits observeProspects auto-capture.
 */
export async function verifyCandidate(profile, candidate, options = {}) {
  const scope = candidateScope(profile, candidate);
  if (!scope) return reject("Candidate is outside the company-approved site, territory or offer scope.");
  const read = options.fetchRead ?? fetchBrowserRead;
  let response;
  try {
    response = await read(scope.source.href, [scope.source.hostname], {
      accept:"text/html", "user-agent":"NexusBusinessResearch/1.0",
    });
  } catch { return reject("Approved public website could not be read."); }
  const type = String(response?.headers?.["content-type"] ?? "");
  if (response?.status !== 200 || !/^text\/html(?:;|$)/i.test(type) ||
    !Buffer.isBuffer(response.body) || response.body.length > MAX_HTML) {
    return reject("Public HTML response failed the bounded verification checks.");
  }
  const html = response.body.toString("utf8");
  const markup = visibleMarkup(html);
  const prose = stripMarkup(markup);
  if (/\b(?:no solicitation|no unsolicited|do not solicit|do not send (?:us )?(?:spam|marketing|commercial)|not for (?:marketing|solicitation)|not accepting (?:new )?vendors|not accepting unsolicited|(?:guest inquiries|guest questions|reservations|booking inquiries|existing customers) only)\b/i.test(prose))
    return reject("Source explicitly disclaims unsolicited outreach.");
  if (/\b(?:captcha|verify you are human|access denied|enable javascript to continue|sign in to continue)\b/i.test(prose))
    return reject("Source requires human or restricted access.");
  const location = withinTerritory(prose, profile.territory, options.approvedAreas);
  const [segment,,relevance] = scope.target;
  const activity = relevance.exec(prose);
  const detail = activity && !/\b(?:not|never|no longer|no)\b[^.?!]{0,40}$/i.test(prose.slice(Math.max(0,activity.index-55), activity.index))
    ? activity[0] : "";
  const name = businessName(html,markup);
  const email = visibleRoleMailbox(markup,scope.source.hostname);
  if (!name || !location || !detail || !email) return reject("Source does not explicitly establish a business name, approved locality, relevant business activity, and unambiguous published role mailbox.");
  return {
    state:"verified-public-business-contact",
    record:{
      name, email, location, segment, offer:scope.offer,
      detail, sourceUrl:scope.source.href, businessContactConfirmed:true,
      proof:{kind:"approved-public-website", checkedAt:new Date().toISOString(),
        publishedRoleMailbox:email, locality:location, observedActivity:detail,
        buyingIntent:false, permissionToSend:false},
    },
  };
}

/**
 * Read at most two approved candidates per cycle; rejected out-of-scope
 * candidates consume no read budget. Each result is unique by email.
 */
export async function verifyCandidates(profile, candidates, options = {}) {
  const records = [], results = [], seen = new Set(), urls = new Set();
  const limit = Math.min(maximumCandidates, Math.max(0, Number.isInteger(options.limit) ? options.limit : maximumCandidates));
  let reads = 0;
  for (const candidate of (Array.isArray(candidates) ? candidates.slice(0,32) : [])) {
    if (!candidateScope(profile,candidate)) continue;
    const key = candidate.sourceUrl;
    if (urls.has(key)) continue;
    urls.add(key);
    if (reads >= limit) break;
    reads++;
    const result = await verifyCandidate(profile,candidate,options);
    results.push(result);
    if (result.record && !seen.has(result.record.email)) {
      seen.add(result.record.email);
      records.push(result.record);
    }
  }
  return {state:"verification-complete", reads, records, results};
}
