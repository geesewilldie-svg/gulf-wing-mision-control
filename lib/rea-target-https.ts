export type ReaTargetHttps = {
  version: 1;
  url: string;
  origin: string;
  hostname: string;
  checkedAt: string;
  state: "headers-observed" | "redirect-refused" | "blocked" | "unavailable";
  status: number | null;
  contentType: string | null;
  contentLength: number | null;
  pinnedAddress: string | null;
  executionReady: false;
  notice: string;
};
