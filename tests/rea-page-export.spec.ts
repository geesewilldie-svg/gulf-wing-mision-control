import { test, expect } from "@playwright/test";
import { reaPageExport } from "../lib/rea-page-export";
import type { ReaTargetPage } from "../lib/rea-target-page";
const observed: ReaTargetPage = {
  version: 1,
  url: "https://example.com/path",
  origin: "https://example.com",
  hostname: "example.com",
  checkedAt: "2026-11-28T12:00:00.000Z",
  state: "page-observed",
  executionReady: false,
  text: "<script>untrusted</script>",
  bytes: 26,
  mediaType: "text/html",
  notice: "display notice",
};
test("export projects source and observation context without transport extras", () => {
  const result = reaPageExport({
    ...observed,
    cookie: "PRIVATE",
    rawHeaders: ["secret"],
  } as ReaTargetPage);
  expect(result.source).toBe(observed.text);
  expect(result.target).toEqual({
    url: observed.url,
    origin: observed.origin,
    hostname: observed.hostname,
  });
  expect(result.observedAt).toBe(observed.checkedAt);
  expect(result.executionReady).toBe(false);
  expect(JSON.stringify(result)).not.toContain("PRIVATE");
  expect(JSON.stringify(result)).not.toContain("rawHeaders");
  expect(result.limitations).toContain("not a signed receipt");
  expect(() =>
    reaPageExport({ ...observed, state: "unavailable", text: null }),
  ).toThrow();
});
