import usd from "./usd-contract.json" with { type: "json" };
import duration from "./task-duration-contract.json" with { type: "json" };

export const verificationProfiles = [
  {
    contract: usd,
    label: "USD formatter",
    consentName: "USD",
    scope: "independent host-side USD contract checks",
  },
  {
    contract: duration,
    label: "Task duration formatter",
    consentName: "task duration",
    scope: "independent host-side task duration contract checks",
  },
];

/** @param {readonly string[]} sourcePaths */
export function selectVerificationProfile(sourcePaths) {
  const matches = verificationProfiles.filter(({ contract }) =>
    sourcePaths.includes(contract.sourcePath),
  );
  return matches.length === 1 ? matches[0] : undefined;
}
