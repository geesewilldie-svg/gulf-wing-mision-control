import {test,expect} from "@playwright/test";
test("Business intelligence: reviewed historical benchmarks and zero-cost strategy evaluation",async({page},info)=>{
 const tenant="gulf-wing-cohosting";
 expect((await page.request.post("/api/sync/session",{data:{code:process.env.GW_SYNC_TEST_CODE,role:"controller"}})).ok()).toBe(true);
 const campaignId="business-fixture-"+info.project.name;
 const base={tenant,op:"performance.observation.record",campaignId,channel:"facebook",account:"fixture",currency:"USD",verified:true,revision:0,
 source:"Fixture source",reference:"Fixture reference",leads:10,won:2,revenueCents:40000,spendCents:5000,directCostCents:15000};
 for(const period of [{startDate:"2024-12-01",endDate:"2024-12-08",observedAt:"2024-12-09T12:00:00Z"},{startDate:"2024-12-08",endDate:"2024-12-15",observedAt:"2024-12-16T12:00:00Z",leads:8,won:1}]){
  const response=await page.request.post("/api/sync/operations",{data:{...base,...period}});expect(response.ok()).toBe(true);
 }
 const initial=await (await page.request.get("/api/sync/operations")).json();
 const pair=initial.quantumIntelligence.businessComparisons.comparisons.find((p:any)=>p.campaignId===campaignId);
 expect(pair.current.values.conversion).toBe(12.5);
 await page.emulateMedia({reducedMotion:"reduce"});
 await page.goto("/nexus");
 await page.getByRole("button",{name:"Sales & Agents",exact:true}).click();
 await page.getByRole("button",{name:"Quantum Intelligence",exact:true}).click();
 const panel=page.getByRole("region",{name:"Quantum Intelligence control panel"});
 await panel.getByText(/^Business intelligence benchmarks/).click();
 await panel.getByLabel("Comparable campaign periods").selectOption(pair.current.id);
 await panel.getByRole("button",{name:"Load business benchmarks"}).click();
 const review=panel.getByRole("article",{name:"Business benchmark review"});
 await expect(review.getByText("Prior normalized score: 20 · Current normalized score: 12.5")).toBeVisible();
 await expect(panel.getByRole("button",{name:"Evaluate strategies"})).toBeDisabled();
 await panel.getByLabel("Strategy 1 ID").fill("follow-up");
 await panel.getByLabel("Strategy 2 ID").fill("paid");
 await panel.getByLabel("Additional cost (USD)").nth(1).fill("1");
 await panel.getByLabel("Resources used").first().fill("2");
 await panel.getByLabel("Resources used").nth(1).fill("1");
 await panel.getByLabel("Scenario outcomes (probability, score)").first().fill("1, 80");
 await panel.getByLabel("Scenario outcomes (probability, score)").nth(1).fill("1, 100");
 await panel.getByLabel("I reviewed the business benchmarks and separately entered future costs, resources and probabilities as assumptions.").check();
 await review.evaluate(el=>el.scrollIntoView({block:"start"}));
 console.log("QUANTUM_BUSINESS_"+info.project.name+":"+(await page.screenshot({type:"jpeg",quality:35})).toString("base64"));
 await panel.getByRole("button",{name:"Evaluate strategies"}).click();
 const results=panel.getByRole("region",{name:"Quantum evaluation results"});
 await expect(results.locator(".quantum-recommended-value")).toHaveText("follow-up",{timeout:20000});
 await expect(results.getByText(/Source: Reviewed historical business benchmarks/)).toBeVisible();
 await expect(results.getByRole("heading",{name:"paid · Blocked: additional spending"})).toBeVisible();
 const after=await (await page.request.get("/api/sync/operations")).json();
 expect(after.jobs.length).toBe(initial.jobs.length);
 const run=after.quantumIntelligence.recentRuns.find((r:any)=>r.businessEvidence?.currentObservationId===pair.current.id);
 expect(run.businessEvidence.currentScore).toBe(12.5);
 expect(run.source).toBe("business-evidence-reviewed");
});
