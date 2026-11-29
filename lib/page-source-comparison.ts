import type { PageObservationHistory } from "./page-observation-history";
import type { ReaTargetPage } from "./rea-target-page";
export function comparePageSource(
  current: ReaTargetPage,
  history: PageObservationHistory,
) {
  const base = {
    historyReadAt: history.readAt,
    currentUrl: current.url,
    currentRunId: current.runId,
    currentCheckedAt: current.checkedAt,
  };
  if (
    current.state !== "page-observed" ||
    !current.runId ||
    !/^[a-f0-9]{64}$/.test(current.sourceSha256 || "") ||
    history.state !== "available"
  )
    return { ...base, state: "unavailable" as const };
  const earlier = history.records
    .filter(
      (record) =>
        record.url === current.url &&
        record.runId !== current.runId &&
        record.finishedAt < current.checkedAt,
    )
    .sort((a, b) => b.finishedAt.localeCompare(a.finishedAt));
  if (!earlier.length) return { ...base, state: "no-baseline" as const };
  if (earlier.length > 1 && earlier[0].finishedAt === earlier[1].finishedAt)
    return { ...base, state: "ambiguous" as const };
  const baseline = earlier[0];
  return {
    ...base,
    state:
      baseline.sourceSha256 === current.sourceSha256
        ? ("same-source" as const)
        : ("different-source" as const),
    baselineRunId: baseline.runId,
    baselineCheckedAt: baseline.finishedAt,
    baselineSha256: baseline.sourceSha256,
    currentSha256: current.sourceSha256,
  };
}
