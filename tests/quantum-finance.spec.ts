import {test,expect} from "@playwright/test";
test("Company financial reports and reviewed allocation, desktop and mobile",async({page,playwright,baseURL},info)=>{
 const tenant="gulf-wing-cohosting",mobile=info.project.name==="mobile",reference="finance-fixture-"+info.project.name;
 expect((await page.request.post("/api/sync/session",{data:{code:process.env.GW_SYNC_TEST_CODE,role:"controller"}})).ok()).toBe(true);
 const display=await playwright.request.newContext({baseURL});
 await display.post("/api/sync/session",{data:{code:process.env.GW_SYNC_TEST_CODE,role:"display"}});
 expect((await display.post("/api/sync/operations",{data:{op:"finance.period.record",tenant}})).status()).toBe(403);await display.dispose();
 await page.emulateMedia({reducedMotion:"reduce"});await page.goto("/nexus");
 await page.getByRole("button",{name:"Sales & Agents",exact:true}).click();await page.getByRole("button",{name:"Quantum Intelligence",exact:true}).click();
 const panel=page.getByRole("region",{name:"Quantum Intelligence control panel"});
 await panel.getByText("Financial management & capital allocation",{exact:true}).click();
 await panel.getByText("Record or correct a financial report",{exact:true}).click();
 await panel.getByLabel("Finance period start (UTC)").fill(mobile?"2024-02-01":"2024-01-01");
 await panel.getByLabel("Finance period end, exclusive (UTC)").fill(mobile?"2024-03-01":"2024-02-01");
 await panel.getByLabel("Finance evidence time (device local)").fill(mobile?"2024-03-03T12:00":"2024-02-03T12:00");
 await panel.getByLabel("Finance reporting basis").selectOption("accrual");await panel.getByLabel("Finance evidence reference ID").fill(reference);
 for(const [label,amount] of [["Finance reported operating revenue (USD)","5000"],["Finance direct operating costs (USD)","1500"],["Finance other operating overhead (USD)","1000"],["Finance unrestricted operating cash at close (USD)","5000"],["Finance minimum cash reserve (USD)","2000"],["Finance unpaid commitments outside reserve (USD)","500"]]){
  await panel.getByLabel(label,{exact:true}).fill(amount);
 }
 await expect(panel.getByRole("button",{name:"Save financial report"})).toBeDisabled();
 await panel.getByLabel("I reviewed the financial source for this company and confirm these amounts and reporting basis.").check();
 await panel.getByRole("button",{name:"Save financial report"}).click();
 const latest=panel.getByRole("article",{name:"Latest financial report"});
 await expect(latest.getByText("50.00%",{exact:true})).toBeVisible();
 await expect(latest.getByText("$2,500.00",{exact:true})).toHaveCount(2);
 const snapshot=await (await page.request.get("/api/sync/operations")).json();
 const row=snapshot.quantumIntelligence.finance.reports[0];expect(row.sourceRef).toBe(reference);
 await panel.getByText("Record or correct a financial report",{exact:true}).click();
 await panel.getByText("Compare capital allocation options",{exact:true}).click();
 await panel.getByLabel("Finance improvement benchmark (USD)").fill("1000");
 await panel.getByLabel("Finance available staff-hours").fill("20");
 await panel.getByRole("button",{name:"Add allocation option"}).click();
 for(const [i,key,hours,scenario] of [[0,"existing-capacity","15","0.5, 800, 300, 0, 0\n0.5, -100, 300, 0, 0"],[1,"new-equipment","10","1, 1000, 800, 0, 100"],[2,"over-capacity","21","1, 2000, 200, 0, 0"]] as const){
  await panel.getByLabel("Allocation option "+(i+1)+" ID").fill(key);
  await panel.getByLabel("Finance reserved staff-hours",{exact:true}).nth(i).fill(hours);
  await panel.getByLabel("Allocation scenarios (probability, revenue change USD, savings USD, new expense USD, capital USD)").nth(i).fill(scenario);
 }
 await panel.getByRole("button",{name:"Prepare allocation comparison"}).click();
 const review=panel.getByRole("article",{name:"Capital allocation review"});
 await expect(review.getByText(/Expected estimated operating improvement: \$650.00/)).toBeVisible();
 await expect(review.getByRole("heading",{name:"new-equipment · Blocked: additional spending"})).toBeVisible();
 await expect(review.getByRole("heading",{name:"over-capacity · Blocked: staff capacity"})).toBeVisible();
 await expect(review.getByRole("button",{name:"Save allocation evaluation"})).toBeDisabled();
 await review.getByRole("checkbox").check();await review.evaluate(el=>el.scrollIntoView({block:"start"}));
 console.log("QUANTUM_FINANCE_"+info.project.name+":"+(await page.screenshot({type:"jpeg",quality:35})).toString("base64"));
 await review.getByRole("button",{name:"Save allocation evaluation"}).click();
 const results=panel.getByRole("region",{name:"Quantum evaluation results"});
 await expect(results.locator(".quantum-recommended-value")).toHaveText("existing-capacity");
 await expect(results.getByRole("heading",{name:"Reviewed financial allocation"})).toBeVisible();
 const after=await (await page.request.get("/api/sync/operations")).json(),run=after.quantumIntelligence.recentRuns.find((r:any)=>r.financeEvidence?.source.id===row.id);
 expect(run.recommendation).toBe("existing-capacity");expect(after.jobs.length).toBe(snapshot.jobs.length);expect(JSON.stringify(run)).not.toContain(reference);
 // Correcting the exact report invalidates subsequent council review.
 const corrected=await page.request.post("/api/sync/operations",{data:{op:"finance.period.record",tenant,startDate:mobile?"2024-02-01":"2024-01-01",endDate:mobile?"2024-03-01":"2024-02-01",
  observedAt:mobile?"2024-03-05T12:00:00Z":"2024-02-05T12:00:00Z",basis:"accrual",currency:"USD",sourceRef:reference,verified:true,revision:row.revision,
  revenueCents:500000,directCostCents:150000,overheadCents:100000,cashCents:490000,reserveCents:200000,unreservedCommitmentsCents:50000}});
 expect(corrected.ok()).toBe(true);
 expect((await page.request.post("/api/sync/operations",{data:{op:"quantum.coordinate",tenant,runId:run.id}})).status()).toBe(409);
 const graph=await (await page.request.get("/api/sync/agent-graph")).json();
 expect(graph.edges).toContainEqual({source:"capability:quantum:finance",target:"ops:"+tenant+":financial-management",type:"role"});
 expect(JSON.stringify(graph)).not.toContain(reference);
});
