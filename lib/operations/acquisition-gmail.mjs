import { email, OpsError } from "./csv.mjs";
import { readSecret } from "./vault.mjs";

const origin = "https://gmail.googleapis.com/gmail/v1/users/me";
const tokenURL = "https://oauth2.googleapis.com/token";
const fail = () => { throw new OpsError(503, "Gmail authorization or response unavailable."); };
async function bounded(response, max = 1_000_000) {
  if (!response.ok || !response.body) fail();
  const reader = response.body.getReader(), chunks = [];
  let count = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      count += value.byteLength;
      if (count > max) { await reader.cancel(); fail(); }
      chunks.push(Buffer.from(value));
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } finally { reader.releaseLock(); }
}
function providerId(id) {
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,120}$/.test(id)) fail();
  return id;
}
function mailbox(value) {
  const address=email(value);
  if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(address)) fail();
  return address;
}
function header(value, limit = 250) {
  if (typeof value !== "string" || !value || value.length > limit || /[\r\n\0]/.test(value)) fail();
  return value;
}
function mimeHeader(value) {
  const s = header(value);
  return /^[\x20-\x7e]+$/.test(s) ? s : "=?UTF-8?B?" + Buffer.from(s).toString("base64") + "?=";
}
export function mimeMessage(m) {
  const to = mailbox(m.to), from = mailbox(m.from);
  if (!to || !from || !m.body || m.body.length > 8000) fail();
  const messageId = header(m.messageId);
  if (!/^<[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+>$/.test(messageId)) fail();
  const headers = [
    "From: " + from, "To: " + to, "Reply-To: " + from,
    "Subject: " + mimeHeader(m.subject), "Message-ID: " + messageId,
    "MIME-Version: 1.0", "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
  ];
  if (m.inReplyTo) {
    const ref = header(m.inReplyTo);
    if (!/^<[^<>\s]+@[^<>\s]+>$/.test(ref)) fail();
    headers.push("In-Reply-To: " + ref, "References: " + ref);
  }
  const base64 = Buffer.from(m.body).toString("base64").match(/.{1,76}/g).join("\r\n");
  return Buffer.from(headers.join("\r\n") + "\r\n\r\n" + base64).toString("base64url");
}
function getHeader(message, name) {
  return message.payload?.headers?.find(h => h.name?.toLowerCase() === name.toLowerCase())?.value || "";
}
function sender(message) {
  const value = getHeader(message, "from");
  const raw = /<([^<>]+)>/.exec(value)?.[1] || value;
  try { return email(raw.trim()); } catch { return ""; }
}
export function parseInbound(message) {
  const pieces = [];
  let traversed=0;
  function walk(p, depth=0) {
    if (!p || depth>6 || ++traversed>60) return;
    if (p.mimeType === "text/plain" && !p.filename && typeof p.body?.data === "string")
      pieces.push(Buffer.from(p.body.data.slice(0,12000), "base64url").toString("utf8"));
    if (Array.isArray(p.parts)) p.parts.slice(0,20).forEach(child=>walk(child,depth+1));
  }
  walk(message.payload);
  return {
    id: providerId(message.id), threadId: providerId(message.threadId),
    sender: sender(message), to: getHeader(message,"to").slice(0,250), subject: getHeader(message,"subject").slice(0,250),
    messageId: getHeader(message,"message-id").slice(0,250),
    date: Number(message.internalDate), sent: message.labelIds?.includes("SENT") === true,
    autoSubmitted: getHeader(message,"auto-submitted").toLowerCase(),
    body: (pieces.join("\n") || message.snippet || "").slice(0,4000),
  };
}
// Tokens are read only from the tenant-bound local encrypted vault; provider
// errors, tokens and inbox payloads never enter logs or job results.
export class GmailAcquisitionAdapter {
  constructor(credentials, request = fetch) {
    this.credentials = credentials; this.request = request;
    this.token = null; this.expires = 0;
  }
  static fromVault(store, tenant, ref, request = fetch) {
    let credentials;
    try { credentials = JSON.parse(readSecret(store, tenant, ref)); } catch { fail(); }
    if (!credentials?.clientId || !credentials?.refreshToken) fail();
    return new GmailAcquisitionAdapter(credentials,request);
  }
  async access() {
    if (this.token && Date.now() < this.expires) return this.token;
    const c = this.credentials;
    const body = new URLSearchParams({client_id:c.clientId,refresh_token:c.refreshToken,grant_type:"refresh_token"});
    if (c.clientSecret) body.set("client_secret",c.clientSecret);
    const response = await bounded(await this.request(tokenURL, {
      method:"POST", headers:{"Content-Type":"application/x-www-form-urlencoded"}, body,
      signal:AbortSignal.timeout(5000), redirect:"error",
    }), 32000);
    if (typeof response.access_token !== "string" || !Number.isFinite(Number(response.expires_in))) fail();
    this.token = response.access_token;
    this.expires = Date.now() + Math.max(0, Number(response.expires_in)-60)*1000;
    return this.token;
  }
  async api(path, init = {}) {
    const token = await this.access();
    return await bounded(await this.request(origin + path, {
      ...init, headers:{"Authorization":"Bearer "+token, "Content-Type":"application/json"},
      signal:AbortSignal.timeout(6000), redirect:"error",
    }));
  }
  async profile() {
    const p = await this.api("/profile");
    return email(p.emailAddress);
  }
  async send(m) {
    const body = {raw:mimeMessage(m)};
    if (m.threadId) body.threadId = providerId(m.threadId);
    const receipt = await this.api("/messages/send", {method:"POST",body:JSON.stringify(body)});
    return {id:providerId(receipt.id),threadId:providerId(receipt.threadId)};
  }
  async thread(threadId) {
    const result = await this.api("/threads/" + providerId(threadId) + "?format=full");
    if (!Array.isArray(result.messages) || result.messages.length > 100) fail();
    return result.messages.map(parseInbound);
  }
  async fromContact(contact) {
    // Search inbox, spam and trash rather than relying on unread state. More
    // than one bounded page requires review; sending fails closed.
    const q = new URLSearchParams({q:"from:" + mailbox(contact),maxResults:"30",includeSpamTrash:"true"});
    const result = await this.api("/messages?" + q.toString());
    if (result.nextPageToken) fail();
    return (result.messages || []).map(x=>({id:providerId(x.id),threadId:providerId(x.threadId)}));
  }
  async message(id) {
    return parseInbound(await this.api("/messages/" + providerId(id) + "?format=full"));
  }
  async reconcile(messageId, expected) {
    const q = new URLSearchParams({q:"in:sent rfc822msgid:" + header(messageId).slice(1,-1),maxResults:"5"});
    const result = await this.api("/messages?" + q.toString());
    if (result.nextPageToken || (result.messages || []).length !== 1) return null;
    const m = await this.message(result.messages[0].id);
    return m.sent && m.messageId === messageId &&
      (!expected || (m.sender===expected.from && m.to.toLowerCase()===expected.to))
      ? {id:m.id,threadId:m.threadId} : null;
  }
}
