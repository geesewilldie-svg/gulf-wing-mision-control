import { test, expect } from "@playwright/test";
import { createWorkspace, parseWorkspace } from "../lib/workspace";
import { operatingVentures, ventureProfiles, summarizeEnterprise, validOperations, type OperatingRecord } from "../lib/venture-operations";

const record = (venture: OperatingRecord["venture"], id: string, status: OperatingRecord["status"] = "Planned"): OperatingRecord => ({
  id, venture, title: "Synthetic review", owner: "", due: "2026-12-01", status,
  category: ventureProfiles[venture].categories[0], notes: "",
  checks: [{ label: "Evidence", done: false }],
});

test("legacy workspace and record validation survive new subsidiary desks", () => {
  expect(parseWorkspace(JSON.stringify(createWorkspace())).venture).toBe("Gulf Wing Holding Company");
  const records = operatingVentures.map((v, i) => record(v, "test-" + i));
  expect(validOperations({ revision: 0, records }).records).toHaveLength(7);
  for (const venture of ["Technologies", "Mobile Laundry", "Lawn & Landscape"]) {
    expect(parseWorkspace(JSON.stringify({ ...createWorkspace(), venture })).venture).toBe(venture);
  }
  expect(() => validOperations({ revision: 0, records: [{ ...records[0], category: "Unknown" }] })).toThrow();
});

test("group summaries exclude incubator and closed records", () => {
  const records = [
    record("Technologies", "one", "Blocked"),
    record("Mobile Laundry", "two"),
    record("Lawn & Landscape", "three", "Complete"),
    record("Future Ventures", "four", "Blocked"),
    record("Gulf Wing Holding Company", "five"),
  ];
  const summary = summarizeEnterprise(validOperations({ revision: 1, records }), "2026-12-09");
  expect(summary).toMatchObject({ open: 3, blocked: 1, overdue: 3, reviews: 3, governance: 1 });
});

test("enterprise navigation displays honest missing-data states and independent desks", async ({ page }) => {
  await page.goto("/");
  const command = page.getByRole("region", { name: "Enterprise command center" });
  await expect(command.getByRole("heading", { name: "Executive briefing" })).toBeVisible();
  await command.getByRole("button", { name: "Finance", exact: true }).click();
  await expect(command.getByText("Ledger not connected")).toHaveCount(6);
  await command.getByRole("button", { name: "Governance", exact: true }).click();
  await expect(command.getByRole("button", { name: "New Corporate decision record" })).toBeDisabled();
  await command.getByRole("button", { name: "Overview", exact: true }).click();
  await command.getByRole("button", { name: /Technologies/ }).click();
  await expect(page.getByRole("region", { name: "Technologies operating workspace" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
});
