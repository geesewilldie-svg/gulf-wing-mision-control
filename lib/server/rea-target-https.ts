import {
  request as httpsRequest,
  Agent,
  type RequestOptions,
} from "node:https";
import type { IncomingMessage } from "node:http";
import { checkServerIdentity, type TLSSocket } from "node:tls";
import { isIP } from "node:net";
import type { LookupFunction } from "node:net";
import { reviewReaTarget } from "../rea-target-review";
import type { ReaTargetHttps } from "../rea-target-https";
import { observeReaTargetDns, publicReaAddress } from "./rea-target-dns";
import { SyncError } from "./sync-store";
type Address = { address: string; family: 4 | 6 };
function canonical(value: string) {
  return isIP(value) === 6
    ? new URL(`http://[${value}]/`).hostname.slice(1, -1)
    : value;
}
export async function pinnedReaRequest<T>(
  target: ReturnType<typeof reviewReaTarget>,
  address: Address,
  signal: AbortSignal,
  method: "HEAD" | "GET",
  consume: (response: IncomingMessage) => Promise<T>,
  request = httpsRequest,
) {
  if (
    !publicReaAddress(address.address) ||
    isIP(address.address) !== address.family
  )
    throw Error("Unsupported destination");
  signal.throwIfAborted();
  const lookup: LookupFunction = (host, options, callback) => {
    if (host !== target.hostname) {
      callback(Error("Unexpected lookup host"), "", 0);
      return;
    }
    if (typeof options === "object" && options.all)
      (callback as any)(null, [
        { address: address.address, family: address.family },
      ]);
    else callback(null, address.address, address.family);
  };
  const agentOptions = {
    keepAlive: false,
    maxCachedSessions: 0,
    maxSockets: 1,
    maxTotalSockets: 1,
    proxyEnv: { NODE_ENV: "production" as const },
  };
  const agent = new Agent(agentOptions);
  const options: RequestOptions & { autoSelectFamily: false } = {
    protocol: "https:",
    hostname: target.hostname,
    port: 443,
    path: target.pathname,
    method,
    servername: target.hostname,
    rejectUnauthorized: true,
    checkServerIdentity: (_host, cert) =>
      checkServerIdentity(target.hostname, cert),
    minVersion: "TLSv1.2",
    agent,
    lookup,
    family: address.family,
    autoSelectFamily: false,
    maxHeaderSize: 8192,
    signal,
    headers: {
      Host: target.hostname,
      Accept: "*/*",
      ...(method === "GET" ? { "Accept-Encoding": "identity" } : {}),
      "User-Agent": "NexusTargetCheck/1",
      Connection: "close",
    },
  };
  try {
    return await new Promise<T>((resolve, reject) => {
      const peer = (socket: TLSSocket) =>
        socket.authorized === true &&
        typeof socket.remoteAddress === "string" &&
        publicReaAddress(socket.remoteAddress) &&
        canonical(socket.remoteAddress) === canonical(address.address);
      const req = request(options, (res) => {
        try {
          signal.throwIfAborted();
          if (
            !peer(res.socket as TLSSocket) ||
            !Number.isInteger(res.statusCode) ||
            res.statusCode! < 200 ||
            res.statusCode! > 599 ||
            res.rawHeaders.length > 100
          )
            throw Error("Unsupported response");
          void consume(res)
            .then(resolve, reject)
            .finally(() => {
              res.destroy();
              req.destroy();
            });
        } catch (error) {
          reject(error);
          res.destroy();
          req.destroy();
        }
      });
      req.maxHeadersCount = 50;
      req.once("socket", (socket) => {
        socket.once("secureConnect", () => {
          try {
            signal.throwIfAborted();
            if (!peer(socket as TLSSocket))
              throw Error("Destination or TLS mismatch");
            req.end();
          } catch (error) {
            req.destroy(error as Error);
          }
        });
      });
      let interim = 0;
      req.on("information", () => {
        if (++interim > 2) req.destroy(Error("Too many interim responses"));
      });
      req.on("upgrade", (_res, socket) => {
        reject(Error("Protocol upgrade refused"));
        socket.destroy();
        req.destroy();
      });
      req.once("error", reject);
      req.setTimeout(4000, () => req.destroy(Error("Header check timed out")));
    });
  } finally {
    agent.destroy();
  }
}
export async function pinnedReaHead(
  target: ReturnType<typeof reviewReaTarget>,
  address: Address,
  signal: AbortSignal,
  request = httpsRequest,
) {
  return pinnedReaRequest(
    target,
    address,
    signal,
    "HEAD",
    async (res) => {
      const type = res.headers["content-type"],
        length = res.headers["content-length"];
      return {
        status: res.statusCode!,
        contentType:
          typeof type === "string" &&
          type.length <= 200 &&
          !/[\x00-\x1f\x7f-\x9f]/.test(type)
            ? type
            : null,
        contentLength:
          typeof length === "string" &&
          /^\d{1,16}$/.test(length) &&
          Number.isSafeInteger(Number(length))
            ? Number(length)
            : null,
      };
    },
    request,
  );
}
const probes = { dns: observeReaTargetDns, head: pinnedReaHead };
let active = 0;
export async function observeReaTargetHttps(
  value: unknown,
  signal: AbortSignal,
  read = probes,
): Promise<ReaTargetHttps> {
  let target;
  try {
    target = reviewReaTarget(value);
  } catch (error) {
    throw new SyncError(400, (error as Error).message);
  }
  signal.throwIfAborted();
  if (active >= 2) throw new SyncError(429, "Target HTTPS checking is busy.");
  active++;
  const base = {
    version: 1 as const,
    url: target.url,
    origin: target.origin,
    hostname: target.hostname,
    executionReady: false as const,
    status: null,
    contentType: null,
    contentLength: null,
    pinnedAddress: null,
  };
  const bounded = AbortSignal.any([signal, AbortSignal.timeout(10000)]);
  try {
    const dns = await read.dns(target.url, bounded);
    bounded.throwIfAborted();
    if (
      dns.url !== target.url ||
      dns.hostname !== target.hostname ||
      dns.origin !== target.origin ||
      dns.state !== "public-only" ||
      !dns.addresses.length ||
      dns.addresses.some((item) => !publicReaAddress(item.address))
    )
      return {
        ...base,
        checkedAt: new Date().toISOString(),
        state: dns.state === "blocked" ? "blocked" : "unavailable",
        notice:
          "Fresh public-only DNS was not established. No HTTPS request was started.",
      };
    const chosen =
      dns.addresses.find((item) => item.family === 4) || dns.addresses[0];
    const headers = await read.head(target, chosen, bounded);
    bounded.throwIfAborted();
    const redirect = headers.status >= 300 && headers.status < 400;
    return {
      ...base,
      ...headers,
      checkedAt: new Date().toISOString(),
      pinnedAddress: chosen.address,
      state: redirect ? "redirect-refused" : "headers-observed",
      notice: redirect
        ? "The pinned HTTPS endpoint returned a redirect-class status. No redirect was followed and its destination was withheld. No page body, browser, REA or model was used."
        : "Response metadata was observed using one fresh DNS-pinned, TLS-verified HEAD request. Status and declared length do not prove page content, ownership or site health. No page body, browser, REA or model was used. Browser/subresource inspection remains unconnected.",
    };
  } catch (error) {
    if (signal.aborted)
      throw new SyncError(
        499,
        "Target HTTPS check cancelled; the site may already have received its HEAD request.",
      );
    return {
      ...base,
      checkedAt: new Date().toISOString(),
      state: "unavailable",
      notice:
        "The bounded DNS/TLS/header check could not be accepted. The endpoint may have received a HEAD request; no retry or redirect was attempted. No page body, browser, REA or model was used.",
    };
  } finally {
    active--;
  }
}
