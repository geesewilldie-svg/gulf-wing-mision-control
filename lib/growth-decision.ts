/** A local planning calculation. No account access, messaging, or approvals. */
export type SourcedNumber = {
  value: number;
  basis: "operator-confirmed" | "estimate";
  source: string;
  observedOn: string;
  validThrough?: string;
};

export type GrowthScenario = {
  industry: string;
  channel: string;
  currency: string;
  unit: string;
  period: string;
  reviewedOn: string;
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

function isCalendarDate(value: string): boolean {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

export function reviewGrowthScenario(input: GrowthScenario) {
  for (const label of [input.industry, input.channel, input.unit, input.period]) {
    if (!label?.trim()) throw new Error("A planning label is missing.");
  }
  if (!/^[A-Z]{3}$/.test(input.currency)) throw new Error("A currency code is required.");
  if (!isCalendarDate(input.reviewedOn)) throw new Error("A valid review date is required.");
  const evidence = fields.map(field => {
    const datum = input[field];
    if (!datum || !datum.source?.trim() ||
        !isCalendarDate(datum.observedOn) || datum.observedOn > input.reviewedOn ||
        (datum.validThrough !== undefined &&
         (!isCalendarDate(datum.validThrough) || datum.validThrough < datum.observedOn)) ||
        !["operator-confirmed", "estimate"].includes(datum.basis) ||
        !Number.isSafeInteger(datum.value) || datum.value < 0 ||
        datum.value > (field.endsWith("Cents") ? 100_000_000 : 1_000_000)) {
      throw new Error(`Invalid or unsourced input: ${field}.`);
    }
    return {
      field, value: datum.value, basis: datum.basis, source: datum.source.trim(),
      observedOn: datum.observedOn, validThrough: datum.validThrough ?? null,
      expired: datum.validThrough !== undefined && datum.validThrough < input.reviewedOn,
    };
  });

  const unitContributionCents = input.priceCents.value - input.variableCostCents.value;
  const expectedOrders = input.expectedOrders.value;
  const modeledOrders = Math.min(expectedOrders, input.capacity.value);
  const spend = input.acquisitionSpendCents.value;
  const contributionCents = modeledOrders * unitContributionCents - spend;
  const breakEvenOrders = unitContributionCents > 0 ? Math.ceil(spend / unitContributionCents) : null;
  const estimatedInputs = fields.filter(field => input[field].basis === "estimate");
  const unconfirmedBusinessInputs = estimatedInputs.filter(field => field !== "expectedOrders");
  const expiredInputs = evidence.filter(datum => datum.expired).map(datum => datum.field);
  const decision = expiredInputs.length ? "refresh-evidence"
    : modeledOrders === 0 ? "no-modeled-sales"
    : contributionCents <= 0 ? "not-viable-as-modeled"
    : unconfirmedBusinessInputs.length ? "confirm-business-inputs"
    : "candidate-for-owner-review";

  return {
    decision, modeledOrders, unservedOrders: expectedOrders - modeledOrders,
    contributionCents, unitContributionCents, breakEvenOrders, estimatedInputs,
    reviewedOn: input.reviewedOn, evidence, expiredInputs,
    externalActionsAllowed: false as const,
  };
}

/** Stress-test lead volume without changing price, capacity, or planned spend. */
export function compareGrowthDemand(input: GrowthScenario, downsideOrders: SourcedNumber) {
  const baseline = reviewGrowthScenario(input);
  const downside = reviewGrowthScenario({ ...input, expectedOrders: downsideOrders });
  if (downsideOrders.value > input.expectedOrders.value) {
    throw new Error("Downside orders cannot exceed expected orders.");
  }

  // A positive baseline is not a recommendation if demand evidence is stale
  // or the same channel cannot cover its costs at the lower volume.
  const decision = baseline.decision !== "candidate-for-owner-review" ? baseline.decision
    : downside.decision === "refresh-evidence" ? "refresh-evidence"
    : downside.decision !== "candidate-for-owner-review" ? "validate-demand"
    : "candidate-for-owner-review";

  return { decision, baseline, downside, externalActionsAllowed: false as const };
}

/** Compare alternatives for the same service, time window and available capacity.
 * These are mutually exclusive plans, not a combined marketing budget. */
export function compareGrowthChannels(
  first: GrowthScenario, firstDownside: SourcedNumber,
  second: GrowthScenario, secondDownside: SourcedNumber,
) {
  const a = compareGrowthDemand(first, firstDownside);
  const b = compareGrowthDemand(second, secondDownside);
  for (const field of ["industry", "currency", "unit", "period", "reviewedOn"] as const) {
    if (first[field] !== second[field]) throw new Error(`Channel comparison requires matching ${field}.`);
  }
  for (const field of ["priceCents", "variableCostCents", "capacity"] as const) {
    if (first[field].value !== second[field].value) {
      throw new Error(`Channel comparison requires matching ${field}.`);
    }
  }
  if (first.channel.trim().toLowerCase() === second.channel.trim().toLowerCase()) {
    throw new Error("Channel alternatives must be distinct.");
  }

  const alternatives = [
    { channel: first.channel.trim(), ...a },
    { channel: second.channel.trim(), ...b },
  ];
  const needsEvidence = alternatives.some(result =>
    result.baseline.expiredInputs.length || result.downside.expiredInputs.length ||
    result.baseline.estimatedInputs.some(field => field !== "expectedOrders"));
  const candidates = alternatives.filter(result => result.decision === "candidate-for-owner-review");
  const best = candidates.length === 1 ? candidates[0] :
    candidates.length === 2 && candidates[0].downside.contributionCents !== candidates[1].downside.contributionCents
      ? candidates.reduce((left, right) => left.downside.contributionCents > right.downside.contributionCents ? left : right)
      : null;

  const decision = needsEvidence ? "refresh-or-confirm-evidence"
    : candidates.length === 0 ? "no-viable-channel"
    : best === null ? "no-clear-preference"
    : "candidate-for-owner-review";

  return {
    decision, alternatives,
    preferredChannel: decision === "candidate-for-owner-review" && best ? best.channel : null,
    externalActionsAllowed: false as const,
  };
}
