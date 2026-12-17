import { Operations } from "./store.mjs";
import { discoverCandidates } from "./client-acquisition.mjs";
import {
  envelope,
  sign,
  readBrowserReceipt,
  validateBrowserReceipt,
} from "./bridge.mjs";
import { readSecret } from "./vault.mjs";
export async function runOnce(store, worker = "operations-worker") {
  store.tick();
  const j = store.claim(worker);
  if (!j) return null;
  try {
    if (j.action !== "desktop") {
      let discovery;
      if (j.agent === "client-acquisition" && j.action === "summary") {
        store.assertRunning(j.tenant);
        store.assertJobPolicy(j);
        if (store.environment !== "test")
          discovery = await discoverCandidates(store.tenant(j.tenant));
      }
      store.execute(j, discovery);
      return store.job(j.tenant, j.id);
    }
    const s = store.get(j.tenant, "desktop-session", j.payload.session);
    if (
      !s ||
      s.revoked ||
      s.expires < Date.now() ||
      Date.now() - s.lastActivity > 300000
    )
      throw Error("Local companion unavailable");
    const request = {
      ...envelope(j.tenant, s.id, j.payload.command),
      jobId: j.id,
      lease: j.lease,
    };
    const body = JSON.stringify(request);
    let receipt;
    try {
      const secret = readSecret(store, j.tenant, s.credentialRef);
      const r = await fetch(`http://127.0.0.1:${s.port}/command`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Nexus-Signature": sign(secret, body),
        },
        body,
        signal: AbortSignal.timeout(20000),
        redirect: "error",
      });
      if (!r.ok) throw Error("Companion rejected");
      const raw = await readBrowserReceipt(r);
      receipt = validateBrowserReceipt(
        secret,
        raw,
        r.headers.get("x-nexus-signature"),
        request,
      );
    } catch {
      store.tx(() =>
        store.finish(
          j,
          {},
          "uncertain",
          "No verified browser outcome; inspect locally before retrying.",
        ),
      );
      return store.job(j.tenant, j.id);
    }
    store.tx(() =>
      store.finish(
        j,
        { type: receipt.type, url: receipt.url, session: s.id },
        "completed",
        "Signed local browser action receipt; no registration or message delivery claimed.",
      ),
    );
    return store.job(j.tenant, j.id);
  } catch {
    store.error(j, false);
    return store.job(j.tenant, j.id);
  }
}

