import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import https from "node:https";
import { OpsError, hash } from "./csv.mjs";
export function sign(secret, body) {
  return createHmac("sha256", secret).update(body).digest("hex");
}
export function verify(secret, body, sig) {
  if (typeof sig !== "string" || !/^[a-f0-9]{64}$/.test(sig)) return false;
  return timingSafeEqual(
    Buffer.from(sign(secret, body), "hex"),
    Buffer.from(sig, "hex"),
  );
}
export function envelope(tenant, session, command) {
  return {
    tenant,
    session,
    command,
    nonce: randomUUID(),
    expires: Date.now() + 15000,
  };
}
function publicIP(a) {
  if (isIP(a) === 4) {
    const [x, y] = a.split(".").map(Number);
    return !(
      x === 0 ||
      x === 10 ||
      x === 127 ||
      x >= 224 ||
      (x === 169 && y === 254) ||
      (x === 172 && y >= 16 && y <= 31) ||
      (x === 192 && [0, 168].includes(y)) ||
      (x === 100 && y >= 64 && y <= 127) ||
      (x === 198 && [18, 19, 51].includes(y)) ||
      (x === 203 && y === 0 && a.split(".")[2] === "113")
    );
  }
  return (
    isIP(a) === 6 &&
    /^[23][0-9a-f]{3}:/i.test(a) &&
    !/^2001:(?:db8|0|10):/i.test(a)
  );
}
export async function resolveBrowserTarget(raw, domains, resolver = lookup) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new OpsError(403, "Invalid browser URL.");
  }
  if (
    u.protocol !== "https:" ||
    (u.port && u.port !== "443") ||
    u.username ||
    u.password ||
    !domains.includes(u.hostname) ||
    isIP(u.hostname)
  )
    throw new OpsError(403, "Browser destination is not allowlisted.");
  const restricted = [
    "facebook.com",
    "messenger.com",
    "instagram.com",
    "threads.net",
    "threads.com",
    "x.com",
    "twitter.com",
    "nextdoor.com",
    "linkedin.com",
    "reddit.com",
    "airbnb.com",
    "vrbo.com",
    "google.com",
    "yelp.com",
    "angi.com",
    "thumbtack.com",
    "bark.com",
    "neighbor.com",
  ];
  if (
    restricted.some(
      (host) => u.hostname === host || u.hostname.endsWith("." + host),
    )
  )
    throw new OpsError(
      403,
      "This platform requires an approved official connector or human assistance. Browser automation cannot bypass its channel policy.",
    );
  const addresses = await resolver(u.hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some((a) => !publicIP(a.address)))
    throw new OpsError(
      403,
      "Private or special browser destinations are blocked.",
    );
  return { url: u.href, addresses };
}
export async function allowedURL(raw, domains, resolver = lookup) {
  return (await resolveBrowserTarget(raw, domains, resolver)).url;
}
export function pinnedLookup(address) {
  return (_host, opts, cb) =>
    opts?.all ? cb(null, [address]) : cb(null, address.address, address.family);
}
export async function fetchBrowserRead(raw, domains, headers = {}) {
  const target = await resolveBrowserTarget(raw, domains);
  const u = new URL(target.url),
    address = target.addresses[0];
  return new Promise((resolve, reject) => {
    const forwarded = Object.fromEntries(
      Object.entries(headers).filter(([k]) =>
        [
          "accept",
          "accept-language",
          "user-agent",
          "cookie",
          "referer",
        ].includes(k.toLowerCase()),
      ),
    );
    const req = https.request(
      u,
      {
        method: "GET",
        headers: forwarded,
        lookup: pinnedLookup(address),
        servername: u.hostname,
        timeout: 10000,
      },
      (res) => {
        const chunks = [];
        let bytes = 0;
        res.on("data", (chunk) => {
          bytes += chunk.length;
          if (bytes > 5000000) {
            res.destroy();
            reject(Error("Browser response exceeds 5 MB."));
          } else chunks.push(chunk);
        });
        res.on("error", reject);
        res.on("end", () =>
          resolve({
            status: res.statusCode,
            headers: Object.fromEntries(
              Object.entries(res.headers)
                .filter(
                  ([k, v]) =>
                    v !== undefined &&
                    ![
                      "transfer-encoding",
                      "connection",
                      "content-length",
                    ].includes(k),
                )
                .map(([k, v]) => [
                  k,
                  Array.isArray(v) ? v.join(", ") : String(v),
                ]),
            ),
            body: Buffer.concat(chunks),
          }),
        );
      },
    );
    req.on("timeout", () => req.destroy(Error("Browser read timed out.")));
    req.on("error", reject);
    req.end();
  });
}
export function checkCommand(c) {
  if (!c || !["navigate", "click", "fill", "press"].includes(c.type))
    throw new OpsError(403, "Browser command is not allowlisted.");
  if (JSON.stringify(c).length > 5000)
    throw new OpsError(413, "Command too large.");
  const label = String(c.label ?? "");
  if (
    /password|passcode|otp|2fa|captcha|payment|credit|card number|purchase|subscribe|buy|accept terms|agree|identity|sign.?up|register|delete|send|submit|join|post|publish/i.test(
      label + " " + new URL(c.url).pathname,
    )
  )
    throw new OpsError(
      403,
      "Sensitive or externally committing steps require a permitted connector or personal action.",
    );
  if (
    c.type === "press" &&
    !["Tab", "ArrowDown", "ArrowUp", "Escape"].includes(c.value)
  )
    throw new OpsError(403, "Key not permitted.");
}
export function checkEnvelope(store, tenant, session, value) {
  const s = store.get(tenant, "desktop-session", session);
  store.assertRunning(tenant);
  if (
    !s ||
    s.revoked ||
    s.expires < Date.now() ||
    Date.now() - s.lastActivity > 5 * 60000
  )
    throw new OpsError(403, "Companion permission expired or was revoked.");
  if (
    value.tenant !== tenant ||
    value.session !== session ||
    !Number.isSafeInteger(value.expires) ||
    value.expires < Date.now() ||
    value.expires > Date.now() + 30000 ||
    typeof value.nonce !== "string" ||
    value.nonce.length > 80
  )
    throw new OpsError(403, "Invalid, expired or foreign command.");
  const nonce = hash(session + ":" + value.nonce);
  if (store.get(tenant, "bridge-nonce", nonce))
    throw new OpsError(409, "Command replay rejected.");
  checkCommand(value.command);
  const minute = Math.floor(Date.now() / 60000),
    counter = s.rateMinute === minute ? s.rateCount : 0;
  if (counter >= 30)
    throw new OpsError(429, "Companion command rate exceeded.");
  store.put(tenant, "desktop-session", session, {
    ...s,
    rateMinute: minute,
    rateCount: counter + 1,
  });
  for (const n of store.list(tenant, "bridge-nonce"))
    if (n.at < Date.now() - 60000)
      store.db
        .prepare(
          "DELETE FROM records WHERE tenant=? AND kind='bridge-nonce' AND id=?",
        )
        .run(tenant, n.id);
  store.put(tenant, "bridge-nonce", nonce, { id: nonce, at: Date.now() });
  return s;
}

export function commandGate() {
  let held = false;
  return () => {
    if (held)
      throw new OpsError(429, "Companion already owns an active command.");
    held = true;
    let released = false;
    return () => {
      if (!released) {
        released = true;
        held = false;
      }
    };
  };
}

export const MAX_BROWSER_RECEIPT_BYTES = 16000;
export async function readBrowserReceipt(response) {
  const reader = response.body?.getReader();
  if (!reader) throw new OpsError(403, "Browser receipt body is missing.");
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BROWSER_RECEIPT_BYTES)
        throw new OpsError(413, "Browser receipt exceeds its size limit.");
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks).toString("utf8");
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}
export function validateBrowserReceipt(
  secret,
  raw,
  signature,
  request,
  at = Date.now(),
) {
  if (
    typeof raw !== "string" ||
    Buffer.byteLength(raw) > MAX_BROWSER_RECEIPT_BYTES ||
    !verify(secret, raw, signature)
  )
    throw new OpsError(403, "Unverified browser receipt.");
  let receipt;
  try {
    receipt = JSON.parse(raw);
  } catch {
    throw new OpsError(403, "Invalid browser receipt.");
  }
  if (
    !receipt ||
    receipt.state !== "completed" ||
    receipt.tenant !== request.tenant ||
    receipt.session !== request.session ||
    receipt.jobId !== request.jobId ||
    receipt.lease !== request.lease ||
    receipt.nonce !== request.nonce ||
    receipt.expires !== request.expires ||
    receipt.expires < at ||
    receipt.commandHash !== sign(secret, JSON.stringify(request.command)) ||
    receipt.type !== request.command.type ||
    typeof receipt.url !== "string" ||
    receipt.url.length > 2048
  )
    throw new OpsError(
      403,
      "Browser receipt does not match the current request.",
    );
  let url;
  try {
    url = new URL(receipt.url);
  } catch {
    throw new OpsError(403, "Invalid browser receipt URL.");
  }
  if (url.protocol !== "https:" || url.username || url.password)
    throw new OpsError(403, "Invalid browser receipt URL.");
  return receipt;
}
