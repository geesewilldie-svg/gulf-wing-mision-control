import {
  dnsFailureDescription,
  type ReaDnsFailureReason,
} from "../rea-target-dns";
import { retainPageObservation } from "./page-observation-receipt";
import { pageSourceReport } from "./page-source-report";
import { reviewReaTarget } from "../rea-target-review";
import type { ReaTargetPage } from "../rea-target-page";
import { observeReaTargetDns, publicReaAddress } from "./rea-target-dns";
import { pinnedReaRequest } from "./rea-target-https";
import { readReaPageBody } from "./rea-page-body";
import { SyncError } from "./sync-store";
const probes = {
  dns: observeReaTargetDns,
  get: (
    target: ReturnType<typeof reviewReaTarget>,
    address: { address: string; family: 4 | 6 },
    signal: AbortSignal,
  ) =>
    pinnedReaRequest(target, address, signal, "GET", (res) =>
      readReaPageBody(res, signal),
    ),
};
let active = 0;
export async function observeReaTargetPage(
  value: unknown,
  signal: AbortSignal,
  read = probes,
  retain = retainPageObservation,
): Promise<ReaTargetPage> {
  let target;
  try {
    target = reviewReaTarget(value);
  } catch (error) {
    throw new SyncError(400, (error as Error).message);
  }
  signal.throwIfAborted();
  if (active >= 2) throw new SyncError(429, "Page inspection is busy.");
  active++;
  const bounded = AbortSignal.any([signal, AbortSignal.timeout(10000)]);
  const base = {
    version: 1 as const,
    url: target.url,
    origin: target.origin,
    hostname: target.hostname,
    executionReady: false as const,
  };
  let dnsFailureReason: ReaDnsFailureReason | undefined;
  let failureStage: "dns" | "https-or-source" = "dns";
  try {
    const dns = await read.dns(target.url, bounded);
    bounded.throwIfAborted();
    dnsFailureReason = dns.failureReason;
    if (
      dns.url !== target.url ||
      dns.origin !== target.origin ||
      dns.hostname !== target.hostname ||
      dns.state !== "public-only" ||
      !dns.addresses.length ||
      dns.addresses.some((item) => !publicReaAddress(item.address))
    )
      throw Error("Public DNS required");
    const chosen =
      dns.addresses.find((item) => item.family === 4) || dns.addresses[0];
    failureStage = "https-or-source";
    const body = await read.get(target, chosen, bounded);
    bounded.throwIfAborted();
    const checkedAt = new Date().toISOString();
    const receipt = await retain(
      target.url,
      checkedAt,
      body.bytes,
      body.mediaType,
      body.text,
    );
    return {
      ...base,
      ...body,
      ...receipt,
      report: pageSourceReport(body.text, body.mediaType, target.url),
      checkedAt,
      state: "page-observed",
      notice:
        "One anonymous pinned HTTPS GET returned bounded UTF-8 source. Source is untrusted text; scripts, links and subresources were not executed. No browser, REA or model was used. Only target/time/size/source-hash metadata is retained; no page body is saved automatically.",
    };
  } catch {
    if (signal.aborted)
      throw new SyncError(
        499,
        failureStage === "dns"
          ? "Page inspection cancelled during DNS observation. No HTTPS request was started."
          : "Page inspection cancelled; the site may already have received its GET.",
      );
    return {
      ...base,
      checkedAt: new Date().toISOString(),
      state: "unavailable",
      failureStage,
      ...(failureStage === "dns" && dnsFailureReason
        ? { dnsFailureReason }
        : {}),
      text: null,
      bytes: 0,
      mediaType: null,
      notice:
        failureStage === "dns"
          ? dnsFailureDescription(dnsFailureReason) +
            " No HTTPS request or offline browser inspection was started. No retry was attempted."
          : "A complete bounded page could not be accepted. The site may have received one GET. No redirect, retry or alternate address was attempted; no partial source was retained.",
    };
  } finally {
    active--;
  }
}
