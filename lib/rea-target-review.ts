export type ReaTargetReview = {
  version: 1;
  url: string;
  origin: string;
  hostname: string;
  pathname: string;
  reviewedAt: string;
  executionReady: false;
  notice: string;
};
export function reviewReaTarget(value: unknown): ReaTargetReview {
  if (
    typeof value !== "string" ||
    !value ||
    !/^https:\/\/[^/]/i.test(value) ||
    value.length > 2000 ||
    /[\s\\\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(value)
  )
    throw Error(
      "Enter one HTTPS address without spaces, credentials, query parameters or fragments.",
    );
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw Error("Enter a complete HTTPS address.");
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    value.includes("?") ||
    value.includes("#")
  )
    throw Error(
      "Use HTTPS on the default port, without credentials, query parameters or fragments.",
    );
  const hostname = url.hostname;
  const labels = hostname.split(".");
  if (
    hostname.length > 253 ||
    labels.length < 2 ||
    labels.some(
      (label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label),
    ) ||
    !/^[a-z][a-z0-9-]{1,62}$/.test(labels.at(-1)!) ||
    /(?:^|\.)(?:localhost|local|internal|lan|home|test|invalid|example|onion|alt)$/.test(
      hostname,
    ) ||
    hostname.endsWith(".home.arpa") ||
    hostname.endsWith(".localdomain")
  )
    throw Error(
      "Choose a named website host, not an IP address, single-label host or local/reserved name. Public DNS reachability is not checked by this review.",
    );
  if (url.href.length > 2000 || url.pathname.length > 1000)
    throw Error("The normalized address or path exceeds this review limit.");
  return {
    version: 1,
    url: url.href,
    origin: url.origin,
    hostname,
    pathname: url.pathname,
    reviewedAt: new Date().toISOString(),
    executionReady: false,
    notice:
      "Address format review only. No DNS lookup, network fetch, browser, REA tool or model was used. This does not verify ownership, public reachability or authorization. Website inspection execution is not connected; DNS, redirect and browser traffic controls remain required.",
  };
}
