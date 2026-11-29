import { test, expect } from "@playwright/test";
import { comparePageSource } from "../lib/page-source-comparison";
import type { ReaTargetPage } from "../lib/rea-target-page";
import type {
  PageObservationHistory,
  PageObservationRecord,
} from "../lib/page-observation-history";
const current: ReaTargetPage = {
  version: 1,
  url: "https://example.com/path",
  origin: "https://example.com",
  hostname: "example.com",
  checkedAt: "2026-11-29T12:00:00.000Z",
  state: "page-observed",
  executionReady: false,
  text: "x",
  bytes: 1,
  mediaType: "text/plain",
  notice: "source",
  runId: "current",
  sourceSha256: "a".repeat(64),
};
const record: PageObservationRecord = {
  runId: "earlier",
  url: current.url,
  finishedAt: "2026-11-29T11:00:00.000Z",
  bytes: 1,
  mediaType: "text/plain",
  sourceSha256: "a".repeat(64),
};
const history: PageObservationHistory = {
  state: "available",
  readAt: current.checkedAt,
  records: [record],
  validRecords: 1,
  withheldRecords: 0,
  occupiedSlots: 1,
  capacity: 100,
  pageLimit: 20,
  generalSiteInspectionReady: false,
  notice: "history",
};
test("compares only the latest strictly earlier record for an exact target, excluding itself", () => {
  expect(comparePageSource(current, history).state).toBe("same-source");
  expect(
    comparePageSource({ ...current, sourceSha256: "b".repeat(64) }, history)
      .state,
  ).toBe("different-source");
  expect(
    comparePageSource(current, {
      ...history,
      records: [
        { ...record, runId: "current" },
        { ...record, url: "https://example.com/other" },
        { ...record, finishedAt: current.checkedAt },
      ],
    }).state,
  ).toBe("no-baseline");
  expect(
    comparePageSource(current, {
      ...history,
      records: [
        record,
        { ...record, runId: "another", sourceSha256: "b".repeat(64) },
      ],
    }).state,
  ).toBe("ambiguous");
  expect(
    comparePageSource({ ...current, sourceSha256: undefined }, history).state,
  ).toBe("unavailable");
  expect(
    comparePageSource(current, { ...history, state: "unavailable" }).state,
  ).toBe("unavailable");
});
