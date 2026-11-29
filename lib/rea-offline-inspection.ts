import type { ReaTargetPage } from "./rea-target-page";
export type ReaOfflineInspection = {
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
