/** A local planning calculation. No account access, messaging, or approvals. */
export type SourcedNumber = {
  value: number;
  basis: "operator-confirmed" | "estimate";
  source: string;
};

export type GrowthScenario = {
  industry: string;
  channel: string;
  currency: string;
  unit: string;
  period: string;
  priceCents: SourcedNumber;
  variableCostCents: SourcedNumber;
  acquisitionSpendCents: SourcedNumber;
  capacity: SourcedNumber;
  expectedOrders: SourcedNumber;
};

const fields = [
  "priceCents", "variableCostCents", "acquisitionSpendCents", "capacity",
  "expectedOrders",
] as const;

export function reviewGrowthScenario(input: GrowthScenario) {
  for (const label of [input.industry, input.channel, input.unit, input.period]) {
    if (!label?.trim()) throw new Error("A planning label is missing.");
  }
  if (!/^[A-Z]{3}$/.test(input.currency)) throw new Error("A currency code is required.");
  for (const field of fields) {
    const datum = input[field];
    if (!datum || !datum.source?.trim() ||
        !["operator-confirmed", "estimate"].includes(datum.basis) ||
        !Number.isSafeInteger(datum.value) || datum.value < 0 ||
        datum.value > (field.endsWith("Cents") ? 100_000_000 : 1_000_000)) {
      throw new Error(`Invalid or unsourced input: ${field}.`);
    }
  }

  const unitContributionCents = input.priceCents.value - input.variableCostCents.value;
  const expectedOrders = input.expectedOrders.value;
  const modeledOrders = Math.min(expectedOrders, input.capacity.value);
  const spend = input.acquisitionSpendCents.value;
  const contributionCents = modeledOrders * unitContributionCents - spend;
  const breakEvenOrders = unitContributionCents > 0 ? Math.ceil(spend / unitContributionCents) : null;
  const estimatedInputs = fields.filter(field => input[field].basis === "estimate");
  const unconfirmedBusinessInputs = estimatedInputs.filter(field => field !== "expectedOrders");
  const decision = modeledOrders === 0 ? "no-modeled-sales"
    : contributionCents <= 0 ? "not-viable-as-modeled"
    : unconfirmedBusinessInputs.length ? "confirm-business-inputs"
    : "candidate-for-owner-review";

  return {
    decision, modeledOrders, unservedOrders: expectedOrders - modeledOrders,
    contributionCents, unitContributionCents, breakEvenOrders, estimatedInputs,
    externalActionsAllowed: false as const,
  };
}
