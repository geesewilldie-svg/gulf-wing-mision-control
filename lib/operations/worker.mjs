import { Operations } from "./store.mjs";
import { envelope, sign } from "./bridge.mjs";
import { readSecret } from "./vault.mjs";
export async function runOnce(store, worker = "operations-worker") {
  store.tick();
  const j = store.claim(worker);
  if (!j) return null;
  try {
    if (j.action !== "desktop") {
      store.execute(j);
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
    const body = JSON.stringify({
      ...envelope(j.tenant, s.id, j.payload.command),
      jobId: j.id,
      lease: j.lease,
    });
    let receipt;
    try {
      const r = await fetch(`http://127.0.0.1:${s.port}/command`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Nexus-Signature": sign(
            readSecret(store, j.tenant, s.credentialRef),
            body,
          ),
        },
        body,
        signal: AbortSignal.timeout(20000),
        redirect: "error",
      });
      if (!r.ok) throw Error("Companion rejected");
      const raw = await r.text();
      const sig = r.headers.get("x-nexus-signature");
      if (sign(readSecret(store, j.tenant, s.credentialRef), raw) !== sig)
        throw Error("Unverified companion receipt");
      receipt = JSON.parse(raw);
      if (
        receipt.jobId !== j.id ||
        receipt.commandHash !==
          sign(
            readSecret(store, j.tenant, s.credentialRef),
            JSON.stringify(j.payload.command),
          ) ||
        receipt.state !== "completed"
      )
        throw Error("Uncertain browser result");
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
