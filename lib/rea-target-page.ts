import type { PageSourceReport } from "./page-source-report";
export type ReaTargetPage = {
  failureStage?: "dns" | "https-or-source";
  runId?: string;
  sourceSha256?: string;
  receiptState?: "saved" | "pending";
  report?: PageSourceReport;
  version: 1;
  url: string;
  origin: string;
  hostname: string;
  checkedAt: string;
  state: "page-observed" | "unavailable";
  executionReady: false;
  text: string | null;
  bytes: number;
  mediaType: string | null;
  notice: string;
};
