import { test, expect } from "@playwright/test";

const tenant = "gulf-wing-cohosting";
test("Quantum controller: evaluate, review constraints, record feedback, calibrate; responsive and private", async ({ page, playwright, baseURL }, info) => {
  const pair=await page.request.post("/api/sync/session",{data:{code:process.env.GW_SYNC_TEST_CODE,role:"controller"}});
  expect(pair.ok()).toBe(true);
  const anonymous=await playwright.request.newContext({baseURL});
  expect((await anonymous.get("/api/sync/operations")).status()).toBe(401);
  const display=await playwright.request.newContext({baseURL});
  expect((await display.post("/api/sync/session",{data:{code:process.env.GW_SYNC_TEST_CODE,role:"display"}})).ok()).toBe(true);
  expect((await display.post("/api/sync/operations",{data:{op:"quantum.evaluate",tenant,input:{}}})).status()).toBe(403);
  expect((await display.get("/api/sync/operations")).status()).toBe(403);
  expect((await page.request.post("/api/sync/operations",{headers:{Origin:"https://foreign.example"},data:{op:"quantum.evaluate",tenant,input:{}}})).status()).toBe(403);
  await anonymous.dispose();await display.dispose();

  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/nexus");
  await page.getByRole("button",{name:"Sales & Agents",exact:true}).click();
  await page.getByRole("button",{name:"Quantum Intelligence",exact:true}).click();
  const panel=page.getByRole("region",{name:"Quantum Intelligence control panel"});
  await expect(panel.getByRole("heading",{name:"Quantum Intelligence",exact:true})).toBeVisible();
  const initial=await (await page.request.get("/api/sync/operations")).json();
  await panel.getByRole("button",{name:"Load fictional example"}).click();
  await expect(panel.getByLabel("Objective ID")).toHaveValue("example-crew-scheduling");
  await panel.getByLabel("Objective ID").fill("quantum-fixture-"+info.project.name);
  await panel.getByLabel("Scenario outcomes (probability, score)").first().fill("0.2, 72\n0.5, 84");
  await panel.getByRole("button",{name:"Evaluate strategies"}).click();
  await expect(panel.getByRole("alert")).toContainText("probabilities must sum to 1");
  expect((await (await page.request.get("/api/sync/operations")).json()).quantumIntelligence.runCount).toBe(initial.quantumIntelligence.runCount);
  await panel.getByLabel("Scenario outcomes (probability, score)").first().fill("0.5, 72\n0.5, 84");
  await expect(panel.getByRole("alert")).toHaveCount(0);
  await panel.getByRole("button",{name:"Add strategy",exact:true}).click();
  await expect(panel.getByRole("group",{name:"Strategy 4"})).toBeVisible();
  await panel.getByRole("button",{name:"Remove strategy 4"}).click();
  await panel.getByRole("heading",{name:"Decision setup"}).evaluate(el=>el.scrollIntoView({block:"start"}));
  console.log("QUANTUM_FORM_"+info.project.name+":"+ (await page.screenshot({type:"jpeg",quality:35})).toString("base64"));
  await panel.getByRole("button",{name:"Evaluate strategies"}).click();
  const results=panel.getByRole("region",{name:"Quantum evaluation results"});
  await expect(results.locator(".quantum-recommended-value")).toHaveText("stable",{timeout:20000});
  await expect(results.getByRole("heading",{name:"paid · Blocked: additional spending"})).toBeVisible();
  await expect(results.getByText("Highest expected score",{exact:true})).toBeVisible();
  const state=await (await page.request.get("/api/sync/operations")).json();
  expect(state.quantumIntelligence.runCount).toBe(initial.quantumIntelligence.runCount+1);
  const run=state.quantumIntelligence.recentRuns.find((r:any)=>r.objective==="quantum-fixture-"+info.project.name);
  expect(run.recommendation).toBe("stable");
  expect(state.jobs.length).toBe(initial.jobs.length);
  const outcome=results.getByRole("region",{name:"Record operator-attested outcome"});
  await expect(outcome.getByRole("button",{name:"Record outcome"})).toBeDisabled();
  await outcome.getByLabel("Strategy actually used").selectOption("stable");
  await outcome.getByLabel("Observed score (0–100)").fill("55");
  await outcome.getByLabel("Evidence record ID").fill("fixture-observed-"+info.project.name);
  await outcome.getByRole("checkbox").check();
  await outcome.getByRole("button",{name:"Record outcome"}).click();
  await expect(outcome.getByText("stable: actual score 55 · Target not met · Operator-attested")).toBeVisible();
  await expect(outcome.getByLabel("Strategy actually used")).toHaveValue("volatile");
  const after=await (await page.request.get("/api/sync/operations")).json();
  expect(after.quantumIntelligence.recentFeedback.find((f:any)=>f.runId===run.id).actualScore).toBe(55);
  expect(JSON.stringify(after.quantumIntelligence)).not.toContain("fixture-observed-"+info.project.name);
  await panel.getByRole("button",{name:"Evaluate strategies"}).click();
  await expect(results.getByText("90.9% (1 outcomes)",{exact:true})).toBeVisible();
  await results.locator(".quantum-recommendation").evaluate(el=>el.scrollIntoView({block:"start"}));
  console.log("QUANTUM_RESULT_"+info.project.name+":"+ (await page.screenshot({type:"jpeg",quality:35})).toString("base64"));

  // All editable controls and cards must fit the panel and viewport on both configured projects.
  const geometry=await panel.evaluate(el=>{
    const right=el.getBoundingClientRect().right, left=el.getBoundingClientRect().left;
    return [...el.querySelectorAll("input,textarea,select,button,.quantum-candidate,.quantum-result")]
      .filter(x=>x.getBoundingClientRect().width>0)
      .map(x=>({left:x.getBoundingClientRect().left,right:x.getBoundingClientRect().right,top:x.getBoundingClientRect().top,
        height:x.getBoundingClientRect().height,tag:x.tagName,type:x.getAttribute("type")||""}))
      .filter(r=>r.left<left-1||r.right>right+1||r.right>window.innerWidth+1||
        ((r.tag==="INPUT"||r.tag==="BUTTON"||r.tag==="SELECT")&&r.type!=="checkbox"&&r.height<43));
  });
  expect(geometry).toEqual([]);
  const graph=await (await page.request.get("/api/sync/agent-graph")).json();
  expect(graph.nodes.filter((n:any)=>n.id.startsWith("capability:quantum"))).toHaveLength(10);
  expect(JSON.stringify(graph)).not.toContain("quantum-fixture-"+info.project.name);
});
