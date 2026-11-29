export type PageObservationRecord = {
  runId: string;
  url: string;
  finishedAt: string;
  bytes: number;
  mediaType: "text/html" | "text/plain";
  sourceSha256: string;
};
export type PageObservationHistory = {
  state: "available" | "not-created" | "unavailable";
  readAt: string;
  records: PageObservationRecord[];
  validRecords: number;
  withheldRecords: number;
  occupiedSlots: number;
  capacity: number;
  pageLimit: number;
  generalSiteInspectionReady: false;
  notice: string;
};
