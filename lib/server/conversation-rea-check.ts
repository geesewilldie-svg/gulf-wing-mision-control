import { reaBrowserSelfTest } from "./rea-browser-self-test";
import { inspectReaReadiness } from "./rea-readiness";
import { inspectReaProtocol } from "./rea-protocol";
const probes = {
  preflight: inspectReaReadiness,
  protocol: inspectReaProtocol,
  browser: reaBrowserSelfTest,
};
export async function conversationReaCheck(
  intent: "preflight" | "protocol" | "browser" | "help",
  signal: AbortSignal,
  read = probes,
) {
  const base = {
    engine: "Nexus REA prerequisites",
    sources: [],
    warnings: [],
    resetHistory: true,
    clearRecordReferences: true,
    routing: {
      mode: "local",
      selected: [],
      reason:
        "Explicit fixed REA check only; no provider, owner context or browser attachment.",
    },
  };
  signal.throwIfAborted();
  if (intent === "help")
    return {
      ...base,
      answer:
        "Say ‘Check REA prerequisites’ to read local runtime/package metadata without executing REA, or ‘Test REA protocol’ to explicitly start a short-lived REA process for initialize/catalog and clean shutdown only. Neither command inspects a website or enables general browser control. Say ‘Run REA owned browser test’ to explicitly start a fresh headless browser for the fixed local fixture and save its diagnostic receipt; no caller site or personal profile is accepted.",
    };
  if (intent === "preflight") {
    const reaPrerequisites = await read.preflight();
    signal.throwIfAborted();
    return {
      ...base,
      reaPrerequisites,
      answer: `The Nexus Node runtime ${reaPrerequisites.runtimeCompatible ? "meets" : "does not meet"} the pinned REA range. ${reaPrerequisites.packageState === "pinned-metadata" ? "Pinned package metadata was found; integrity and execution are not established by this check." : reaPrerequisites.packageState === "missing" ? "The managed package metadata was not found." : "The managed package metadata is different, unavailable or unsafe; it was not accepted."} No REA process, installation or browser was started. General website inspection remains unconnected.`,
    };
  }
  if (intent === "browser") {
    const result = await read.browser(signal);
    signal.throwIfAborted();
    const reaBrowserTest = {
      runId: result.runId,
      startedAt: result.startedAt,
      finishedAt: result.finishedAt,
      reaVersion: result.reaVersion,
      nodeVersion: result.nodeVersion,
      evidenceSha256: result.evidenceSha256,
      receiptState: result.receiptState,
      evidenceId: result.evidenceId,
      completeness: result.completeness,
      notice: result.notice,
    };
    return {
      ...base,
      engine: "Nexus REA owned browser test",
      reaBrowserTest,
      routing: {
        mode: "local",
        selected: [],
        reason:
          "Explicit fixed owned-browser fixture diagnostic; no caller target, personal account, external site or model.",
      },
      answer: `The owned browser test completed with matching fixture evidence and accepted cleanup. ${result.receiptState === "saved" ? "Its metadata receipt was saved locally." : "Its receipt save is pending or unconfirmed; do not rerun solely to save it."} No personal profile, account or external site was inspected. General website inspection remains unconnected.`,
    };
  }
  const reaProtocol = await read.protocol(signal);
  signal.throwIfAborted();
  return {
    ...base,
    engine: "Nexus REA protocol check",
    reaProtocol,
    answer: `The REA initialize/catalog exchange and clean shutdown completed for this check. ${reaProtocol.tools.length} reviewed tool definitions were reported. No tool was called, no browser was attached and no model was contacted. This does not establish general website inspection readiness.`,
  };
}
