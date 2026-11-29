export type ReaDnsFailureReason =
  | "resolver-refused"
  | "timeout"
  | "name-not-found"
  | "incomplete"
  | "no-addresses"
  | "unsupported"
  | "unavailable";
export function dnsFailureDescription(reason?: ReaDnsFailureReason) {
  const messages: Record<ReaDnsFailureReason, string> = {
    "resolver-refused":
      "The configured resolver refused at least one DNS query.",
    timeout: "At least one DNS query did not complete within its deadline.",
    "name-not-found":
      "The resolver reported name-not-found for at least one DNS query.",
    incomplete: "A complete A/AAAA observation could not be established.",
    "no-addresses": "No A or AAAA addresses were returned.",
    unsupported:
      "DNS coverage or answer format was outside the supported profile.",
    unavailable: "Fresh public-only DNS could not be accepted.",
  };
  return messages[reason || "unavailable"] || messages.unavailable;
}
export type ReaTargetDns = {
  failureReason?: ReaDnsFailureReason;
  version: 1;
  url: string;
  origin: string;
  hostname: string;
  checkedAt: string;
  state: "public-only" | "blocked" | "unavailable";
  answerCount: number;
  blockedAnswers: number;
  addresses: { address: string; family: 4 | 6; ttl: number }[];
  executionReady: false;
  notice: string;
};
