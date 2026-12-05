import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import {
  readGulfWingInbox,
  projectGulfWingInboxEvent,
} from "./gulf-wing-integration";
import { SyncError } from "./sync-store";
export async function loadGulfWingInbox({
  env = process.env,
  fetchImpl = fetch,
  signal,
}: {
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
} = {}): Promise<{
  companyId: string;
  source: "local" | "remote";
  events: ReturnType<typeof projectGulfWingInboxEvent>[];
  checkedAt: string;
}> {
  const companyId = env.GULF_WING_COMPANY_ID;
  if (!companyId || !/^[A-Za-z0-9_-]{1,120}$/.test(companyId))
    throw new SyncError(
      503,
      "Configure the dedicated company inbox on this Nexus host.",
    );
  const remote = env.GULF_WING_INBOX_URL;
  if (!remote)
    return {
      companyId,
      source: "local" as const,
      events: readGulfWingInbox({ env }),
      checkedAt: new Date().toISOString(),
    };
  try {
    const url = new URL(remote),
      key = env.GULF_WING_INBOX_READ_KEY;
    if (
      url.protocol !== "https:" ||
      url.origin !== remote ||
      !/^[a-f0-9]{64}$/.test(key || "") ||
      key === env.GULF_WING_INTEGRATION_KEY
    )
      throw Error();
    const nonce = randomBytes(16).toString("hex"),
      raw = JSON.stringify({ version: 1, companyId, nonce }),
      stamp = String(Math.floor(Date.now() / 1000));
    const sign = (t: string, b: string | Buffer) =>
      createHmac("sha256", Buffer.from(key!, "hex"))
        .update(t + ".")
        .update(b)
        .digest();
    const deadline = AbortSignal.timeout(8000);
    const fetchSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
    fetchSignal.throwIfAborted();
    const response = await fetchImpl(
      remote + "/api/integrations/gulf-wing/inbox",
      {
        method: "POST",
        redirect: "error",
        signal: fetchSignal,
        headers: {
          "Content-Type": "application/json",
          "x-gw-timestamp": stamp,
          "x-gw-signature": sign(stamp, raw).toString("hex"),
        },
        body: raw,
      },
    );
    if (response.status !== 200 || !response.body) {
      await response.body?.cancel();
      throw Error();
    }
    const reader = response.body.getReader(),
      chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        size += part.value.length;
        if (size > 262144) throw Error();
        chunks.push(part.value);
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    const bytes = Buffer.concat(chunks),
      time = response.headers.get("x-gw-timestamp") || "",
      signature = response.headers.get("x-gw-signature") || "";
    if (
      !/^\d{1,12}$/.test(time) ||
      Math.abs(Date.now() / 1000 - Number(time)) > 300 ||
      !/^[a-f0-9]{64}$/.test(signature) ||
      !timingSafeEqual(sign(time, bytes), Buffer.from(signature, "hex"))
    )
      throw Error();
    const value = JSON.parse(bytes.toString("utf8"));
    if (
      value?.version !== 1 ||
      value.companyId !== companyId ||
      value.nonce !== nonce ||
      value.service !== "nexus" ||
      !Array.isArray(value.events) ||
      value.events.length > 200 ||
      Object.keys(value).sort().join(",") !==
        "companyId,events,nonce,service,version"
    )
      throw Error();
    const events = value.events.map((v: unknown) =>
      projectGulfWingInboxEvent(v, companyId),
    );
    if (
      new Set(events.map((v: { eventId: string }) => v.eventId)).size !==
      events.length
    )
      throw Error();
    return {
      companyId,
      source: "remote" as const,
      events,
      checkedAt: new Date().toISOString(),
    };
  } catch {
    throw new SyncError(
      503,
      "The remote company inbox could not be verified. No local fallback was used.",
    );
  }
}
