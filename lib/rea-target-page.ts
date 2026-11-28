export type ReaTargetPage = {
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
