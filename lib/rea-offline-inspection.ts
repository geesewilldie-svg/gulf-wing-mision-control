import type { ReaTargetPage } from "./rea-target-page";
export type ReaOfflineInspection = {
  runId?: string;
  receiptState?: "saved" | "pending";
  version: 1;
  url: string;
  completedAt: string;
  sourceCheckedAt: string;
  sourceSha256: string;
  fragmentSha256: string;
  fragmentBytes: number;
  truncated: boolean;
  evidenceId: string;
  evidenceSha256: string;
  completeness: string;
  executionReady: false;
  notice: string;
};
export type ReaOfflineResult = {
  page: ReaTargetPage;
  snapshot: ReaOfflineInspection;
};

export type ReaOfflineRecord = ReaOfflineInspection & {
  runId: string;
  finishedAt: string;
};
export type ReaOfflineHistory = {
  state: "available" | "not-created" | "unavailable";
  readAt: string;
  records: ReaOfflineRecord[];
  validRecords: number;
  withheldRecords: number;
  occupiedSlots: number;
  capacity: number;
  pageLimit: number;
  generalSiteInspectionReady: false;
  notice: string;
};
