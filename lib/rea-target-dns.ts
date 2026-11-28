export type ReaTargetDns = {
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
