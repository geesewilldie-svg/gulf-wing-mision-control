import { dnsFailureDescription } from "../rea-target-dns";
import { observeReaTargetPage } from "./rea-target-page";
export async function conversationPageSource(
  intent: { url: string } | { help: true },
  signal: AbortSignal,
  inspect = observeReaTargetPage,
) {
  signal.throwIfAborted();
  const base = {
    engine: "Nexus bounded page source",
    sources: [],
    warnings: [],
    resetHistory: true,
    clearRecordReferences: true,
    routing: {
      mode: "local",
      selected: [],
      reason:
        "Explicit anonymous bounded GET only; no owner context, browser, REA or model.",
    },
  };
  if ("help" in intent)
    return {
      ...base,
      answer:
        "Use ‘Inspect page source https://example.com/path’ with one exact named HTTPS URL, without credentials, query parameters or fragments. This sends one anonymous bounded GET after fresh public DNS and TLS checks. It follows no redirects and runs no scripts, browser, REA or model.",
    };
  const pageObservation = await inspect(intent.url, signal);
  signal.throwIfAborted();
  return {
    ...base,
    pageObservation,
    answer:
      pageObservation.state === "page-observed"
        ? `Observed ${pageObservation.bytes} bytes of untrusted source from ${pageObservation.url}. Source is shown as text below. No scripts, subresources, browser, REA or model were used.`
        : pageObservation.failureStage === "dns"
          ? dnsFailureDescription(pageObservation.dnsFailureReason) +
            " No HTTPS request or offline browser inspection was started. No retry was attempted."
          : "A complete bounded page observation was unavailable. The website may have received one GET; no redirect or retry was attempted.",
  };
}
