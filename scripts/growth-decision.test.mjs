import assert from "node:assert/strict";
import test from "node:test";
import { compareGrowthChannels, compareGrowthDemand, reviewGrowthScenario } from "../lib/growth-decision.ts";

const known = (value) => ({ value, basis: "operator-confirmed", source: "Synthetic operating worksheet", observedOn: "2026-12-08" });
const estimate = (value) => ({ value, basis: "estimate", source: "Synthetic scenario, not a demand claim", observedOn: "2026-12-09" });
const cohosting = {
  industry: "cohosting", channel: "property-manager referrals", currency: "USD",
  unit: "turnover", period: "week", reviewedOn: "2026-12-10", priceCents: known(20_000),
  variableCostCents: known(14_000), acquisitionSpendCents: known(6_000),
  capacity: known(4), expectedOrders: estimate(7),
};
const microgreens = {
  industry: "microgreens", channel: "chef samples", currency: "USD",
  unit: "weekly order", period: "week", reviewedOn: "2026-12-10", priceCents: known(1_200),
  variableCostCents: known(800), acquisitionSpendCents: known(4_000),
  capacity: known(8), expectedOrders: estimate(18),
};

test("cohosting decision caps revenue at capacity and stays read-only", () => {
  const { evidence, ...result } = reviewGrowthScenario(cohosting);
  assert.deepEqual(result, {
    decision: "candidate-for-owner-review", modeledOrders: 4, unservedOrders: 3,
    contributionCents: 18_000, unitContributionCents: 6_000, breakEvenOrders: 1,
    estimatedInputs: ["expectedOrders"], reviewedOn: "2026-12-10", expiredInputs: [], externalActionsAllowed: false,
  });
  assert.deepEqual(evidence.find(datum => datum.field === "expectedOrders"), {
    field: "expectedOrders", value: 7, basis: "estimate",
    source: "Synthetic scenario, not a demand claim", observedOn: "2026-12-09",
    validThrough: null, expired: false,
  });
});

test("the same calculation rejects a microgreens channel that needs more orders than capacity permits", () => {
  const result = reviewGrowthScenario(microgreens);
  assert.equal(result.decision, "not-viable-as-modeled");
  assert.equal(result.breakEvenOrders, 10);
  assert.equal(result.contributionCents, -800);
  assert.equal(result.unservedOrders, 10);
});

test("estimated business costs require confirmation even when the scenario looks positive", () => {
  const result = reviewGrowthScenario({ ...cohosting, variableCostCents: estimate(12_000) });
  assert.equal(result.decision, "confirm-business-inputs");
  assert.deepEqual(result.estimatedInputs, ["variableCostCents", "expectedOrders"]);
  assert.equal(result.externalActionsAllowed, false);
});

test("zero capacity and zero margin can never produce a candidate", () => {
  assert.equal(reviewGrowthScenario({ ...cohosting, capacity: known(0) }).decision, "no-modeled-sales");
  const result = reviewGrowthScenario({ ...cohosting, variableCostCents: cohosting.priceCents });
  assert.equal(result.decision, "not-viable-as-modeled");
  assert.equal(result.breakEvenOrders, null);
});

test("missing evidence, invalid units, and unsafe values are rejected", () => {
  for (const datum of [known(-1), known(1.5), known(Infinity), known(100_000_001),
    { ...known(100), source: " " }, { ...known(100), basis: "unverified-kind" }]) {
    assert.throws(() => reviewGrowthScenario({ ...cohosting, priceCents: datum }), /priceCents/);
  }
  assert.throws(() => reviewGrowthScenario({ ...cohosting, unit: " " }), /planning label/);
  assert.throws(() => reviewGrowthScenario({ ...cohosting, currency: "usd" }), /currency/);
});

test("expired capacity and expired demand block recommendations in either industry", () => {
  for (const scenario of [cohosting, microgreens]) {
    for (const field of ["capacity", "expectedOrders"]) {
      const result = reviewGrowthScenario({
        ...scenario, [field]: { ...scenario[field], validThrough: "2026-12-09" },
      });
      assert.equal(result.decision, "refresh-evidence");
      assert.deepEqual(result.expiredInputs, [field]);
      assert.equal(result.externalActionsAllowed, false);
    }
  }
});

test("evidence stays valid on its last day, and impossible or future dates are rejected", () => {
  const price = cohosting.priceCents;
  const onDeadline = reviewGrowthScenario({
    ...cohosting, priceCents: { ...price, validThrough: "2026-12-10" },
  });
  assert.equal(onDeadline.decision, "candidate-for-owner-review");
  for (const change of [
    { observedOn: "2026-02-30" }, { observedOn: "2026-12-11" },
    { observedOn: undefined }, { validThrough: "2026-12-07" },
    { validThrough: "2026-13-01" },
  ]) {
    assert.throws(() => reviewGrowthScenario({
      ...cohosting, priceCents: { ...price, ...change },
    }), /priceCents/);
  }
  assert.throws(() => reviewGrowthScenario({ ...cohosting, reviewedOn: "2026-2-1" }), /review date/);
});

test("a positive baseline does not hide that acquisition spends more than a slower week earns", () => {
  const result = compareGrowthDemand(cohosting, estimate(0));
  assert.equal(result.baseline.contributionCents, 18_000);
  assert.equal(result.downside.contributionCents, -6_000);
  assert.equal(result.downside.evidence.find(item => item.field === "expectedOrders").value, 0);
  assert.equal(result.decision, "validate-demand");
  assert.equal(result.externalActionsAllowed, false);
});

test("downside orders use the same capacity, unit economics, and evidence checks", () => {
  const result = compareGrowthDemand(cohosting, estimate(2));
  assert.equal(result.downside.modeledOrders, 2);
  assert.equal(result.downside.contributionCents, 6_000);
  assert.equal(result.decision, "candidate-for-owner-review");
  const expired = compareGrowthDemand(cohosting, { ...estimate(2), validThrough: "2026-12-09" });
  assert.equal(expired.decision, "refresh-evidence");
  assert.throws(() => compareGrowthDemand(cohosting, estimate(8)), /cannot exceed/);
});

test("a successful worst-case label never overrides a failed baseline", () => {
  const result = compareGrowthDemand(microgreens, estimate(8));
  assert.equal(result.baseline.decision, "not-viable-as-modeled");
  assert.equal(result.downside.decision, "not-viable-as-modeled");
  assert.equal(result.decision, "not-viable-as-modeled");
});

const community = {
  ...cohosting, channel: "community listing",
  acquisitionSpendCents: known(0), expectedOrders: estimate(3),
};

test("channel comparison favors the plan with higher contribution in its downside", () => {
  const result = compareGrowthChannels(cohosting, estimate(2), community, estimate(2));
  assert.equal(result.decision, "candidate-for-owner-review");
  assert.equal(result.preferredChannel, community.channel);
  assert.deepEqual(result.alternatives.map(item => item.downside.contributionCents), [6_000, 12_000]);
  assert.equal(result.externalActionsAllowed, false);
  assert.equal(compareGrowthChannels(community, estimate(2), cohosting, estimate(2)).preferredChannel, community.channel);
});

test("channel comparison rejects mismatched windows, services and shared assumptions", () => {
  for (const patch of [{ currency: "EUR" }, { unit: "home" }, { period: "month" },
    { reviewedOn: "2026-12-11" }, { industry: "microgreens" }, { capacity: known(8) },
    { priceCents: known(10_000) }, { variableCostCents: known(1_000) },
    { channel: " PROPERTY-MANAGER REFERRALS " }]) {
    assert.throws(() => compareGrowthChannels(cohosting, estimate(2), {...community, ...patch}, estimate(2)),
      /matching|distinct/);
  }
});

test("missing business confirmation or expired evidence prevents naming a channel", () => {
  for (const rival of [
    {...community, acquisitionSpendCents: estimate(5_000)},
    {...community, expectedOrders: {...estimate(3), validThrough: "2026-12-09"}},
  ]) {
    const result = compareGrowthChannels(cohosting, estimate(2), rival, estimate(2));
    assert.equal(result.decision, "refresh-or-confirm-evidence");
    assert.equal(result.preferredChannel, null);
  }
  const staleDownside = compareGrowthChannels(cohosting, estimate(2), community, {...estimate(2), validThrough: "2026-12-09"});
  assert.equal(staleDownside.preferredChannel, null);
});

test("ties do not suggest spending and two failing plans do not invent a candidate", () => {
  const tied = compareGrowthChannels(cohosting, estimate(2), community, estimate(1));
  assert.equal(tied.decision, "no-clear-preference");
  assert.equal(tied.preferredChannel, null);
  const second = {...microgreens, channel: "local listings"};
  const failed = compareGrowthChannels(microgreens, estimate(4), second, estimate(2));
  assert.equal(failed.decision, "no-viable-channel");
  assert.equal(failed.preferredChannel, null);
  assert.equal(failed.externalActionsAllowed, false);
});

test("a channel that only works with optimistic demand loses to a resilient alternative", () => {
  const result = compareGrowthChannels(cohosting, estimate(1), community, estimate(1));
  assert.equal(result.alternatives[0].decision, "validate-demand");
  assert.equal(result.alternatives[1].decision, "candidate-for-owner-review");
  assert.equal(result.preferredChannel, community.channel);
});
