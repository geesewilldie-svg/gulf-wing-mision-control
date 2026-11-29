import { Resolver } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { reviewReaTarget } from "../rea-target-review";
import {
  dnsFailureDescription,
  type ReaDnsFailureReason,
} from "../rea-target-dns";
import type { ReaTargetDns } from "../rea-target-dns";
import { SyncError } from "./sync-store";
const denied4 = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  denied4.addSubnet(address, prefix, "ipv4");
const global6 = new BlockList();
global6.addSubnet("2000::", 3, "ipv6");
const denied6 = new BlockList();
for (const [address, prefix] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
] as const)
  denied6.addSubnet(address, prefix, "ipv6");
export function publicReaAddress(value: unknown): boolean {
  if (typeof value !== "string" || value.length > 100 || value.includes("%"))
    return false;
  const family = isIP(value);
  return family === 4
    ? !denied4.check(value, "ipv4")
    : family === 6 &&
        global6.check(value, "ipv6") &&
        !denied6.check(value, "ipv6");
}
class DnsObservationError extends Error {
  constructor(public reason: ReaDnsFailureReason) {
    super("DNS observation unavailable");
  }
}
type Answer = { address: string; family: 4 | 6; ttl: number };
export async function resolveReaDns(
  hostname: string,
  signal: AbortSignal,
  resolver = new Resolver({ timeout: 2000, tries: 1 }),
): Promise<Answer[]> {
  signal.throwIfAborted();
  const cancel = () => resolver.cancel();
  signal.addEventListener("abort", cancel, { once: true });
  let timedOut = false;
  const deadline = setTimeout(() => {
    timedOut = true;
    cancel();
  }, 4000);
  try {
    signal.throwIfAborted();
    const results = await Promise.allSettled([
      resolver.resolve4(hostname, { ttl: true }),
      resolver.resolve6(hostname, { ttl: true }),
    ]);
    signal.throwIfAborted();
    const failures = results.filter(
      (result) =>
        result.status === "rejected" && result.reason?.code !== "ENODATA",
    );
    if (failures.length) {
      const codes = failures.map((result) =>
        result.status === "rejected" ? result.reason?.code : "",
      );
      throw new DnsObservationError(
        codes.some((code) => ["ECONNREFUSED", "EREFUSED"].includes(code))
          ? "resolver-refused"
          : timedOut ||
              codes.some((code) => ["ETIMEOUT", "ETIMEDOUT"].includes(code))
            ? "timeout"
            : codes.includes("ENOTFOUND")
              ? "name-not-found"
              : "incomplete",
      );
    }
    const answers: Answer[] = [];
    for (let i = 0; i < results.length; i++) {
      const result = results[i];
      if (result.status === "rejected") {
        if (result.reason?.code === "ENODATA") continue;
        throw new DnsObservationError("incomplete");
      }
      if (!Array.isArray(result.value) || result.value.length > 32)
        throw new DnsObservationError("unsupported");
      for (const item of result.value)
        answers.push({ ...item, family: i === 0 ? 4 : 6 });
    }
    return answers;
  } finally {
    clearTimeout(deadline);
    signal.removeEventListener("abort", cancel);
  }
}
let active = 0;
export async function observeReaTargetDns(
  value: unknown,
  signal: AbortSignal,
  lookup = resolveReaDns,
): Promise<ReaTargetDns> {
  let target;
  try {
    target = reviewReaTarget(value);
  } catch (error) {
    throw new SyncError(400, (error as Error).message);
  }
  signal.throwIfAborted();
  if (active >= 2)
    throw new SyncError(
      429,
      "Target DNS checking is busy. No page or browser request was started.",
    );
  active++;
  const base = {
    version: 1 as const,
    url: target.url,
    origin: target.origin,
    hostname: target.hostname,
    executionReady: false as const,
  };
  try {
    const observed = await lookup(target.hostname, signal);
    signal.throwIfAborted();
    if (!Array.isArray(observed) || observed.length > 64)
      throw new DnsObservationError("unsupported");
    if (!observed.length) throw new DnsObservationError("no-addresses");
    const unique = new Map<string, Answer>();
    for (const item of observed) {
      if (
        !item ||
        ![4, 6].includes(item.family) ||
        isIP(item.address) !== item.family ||
        !Number.isSafeInteger(item.ttl) ||
        item.ttl < 0 ||
        item.ttl > 2147483647 ||
        item.address.includes("%")
      )
        throw new DnsObservationError("unsupported");
      const address =
        item.family === 6
          ? new URL(`http://[${item.address}]/`).hostname.slice(1, -1)
          : item.address;
      const key = item.family + ":" + address,
        prior = unique.get(key);
      unique.set(key, {
        address,
        family: item.family,
        ttl: Math.min(item.ttl, prior?.ttl ?? item.ttl),
      });
    }
    const addresses = [...unique.values()],
      blocked = addresses.filter(
        (item) => !publicReaAddress(item.address),
      ).length;
    return {
      ...base,
      checkedAt: new Date().toISOString(),
      state: blocked ? "blocked" : "public-only",
      answerCount: addresses.length,
      blockedAnswers: blocked,
      addresses: blocked ? [] : addresses,
      notice: blocked
        ? "At least one DNS answer is outside the conservative public-address profile. All addresses are withheld and no target connection is permitted by this observation. No HTTP, browser, REA or model request was made."
        : "All observed A/AAAA addresses meet the conservative public-address profile at this time. This is not ownership, reachability or connection authorization. DNS may change; transport address pinning, redirects and browser/subresource enforcement remain required. No HTTP, browser, REA or model request was made.",
    };
  } catch (error) {
    if (signal.aborted)
      throw new SyncError(
        499,
        "Target DNS check cancelled. No page or browser request was started.",
      );
    return {
      ...base,
      checkedAt: new Date().toISOString(),
      state: "unavailable",
      failureReason:
        error instanceof DnsObservationError ? error.reason : "unavailable",
      answerCount: 0,
      blockedAnswers: 0,
      addresses: [],
      notice:
        dnsFailureDescription(
          error instanceof DnsObservationError ? error.reason : "unavailable",
        ) +
        " No public-only result or partial addresses were accepted. No HTTP, browser, REA or model request was made.",
    };
  } finally {
    active--;
  }
}
