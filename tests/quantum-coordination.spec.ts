import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import path from "node:path";

test("Quantum council creates real approved peer jobs, processes locally, and shows disagreements",async({page,playwright,baseURL},info)=>{
  const tenant="quantum-council-"+info.project.name;
  const code=process.env.GW_SYNC_TEST_CODE;
  expect((await page.request.post("/api/sync/session",{data:{code,role:"controller"}})).ok()).toBe(true);
  const command=async(op:string, fields:Record<string,unknown>={})=>{
    const r=await page.request.post("/api/sync/operations",{data:{op,tenant,...fields}});
    expect(r.ok()).toBe(true);return r.json();
  };
  const created=await page.request.post("/api/sync/operations",{data:{op:"tenant.create",tenant:"gulf-wing-cohosting",id:tenant,name:"Council fixture "+info.project.name}});
  expect(created.ok()).toBe(true);
  const snapshot=await command("quantum.evaluate",{input:{objective:"council-fixture-"+info.project.name,target:70,resourceLimit:4,riskAversion:0.6,candidates:[
    {key:"steady",costUsd:0,resources:2,scenarios:[{probability:.5,score:72},{probability:.5,score:84}]},
    {key:"upside",costUsd:0,resources:3,scenarios:[{probability:.25,score:40},{probability:.75,score:100}]},
    {key:"lean",costUsd:0,resources:1,scenarios:[{probability:1,score:70}]},
    {key:"paid",costUsd:1,resources:1,scenarios:[{probability:1,score:100}]}
  ]}});
  const run=snapshot.quantumIntelligence.recentRuns[0];
  const display=await playwright.request.newContext({baseURL});
  await display.post("/api/sync/session",{data:{code,role:"display"}});
  expect((await display.post("/api/sync/operations",{data:{op:"quantum.coordinate",tenant,runId:run.id}})).status()).toBe(403);
  await display.dispose();
  expect((await page.request.post("/api/sync/operations",{headers:{Origin:"https://foreign.example"},data:{op:"quantum.coordinate",tenant,runId:run.id}})).status()).toBe(403);
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/nexus");
  await page.getByRole("button",{name:"Sales & Agents",exact:true}).click();
  const operations=page.getByRole("region",{name:"Agent operations",exact:true});
  const company=operations.getByRole("combobox",{name:"Company",exact:true});
  await expect(company.locator('option[value="'+tenant+'"]')).toHaveCount(1);
  await company.selectOption(tenant);
  await operations.getByRole("button",{name:"Quantum Intelligence",exact:true}).click();
  await expect(page.getByRole("region",{name:"Quantum evaluation results"}).getByText("Objective: council-fixture-"+info.project.name,{exact:false})).toBeVisible();
  const council=page.getByRole("region",{name:"Quantum agent coordination"});
  await council.getByRole("button",{name:"Request specialist review"}).click();
  await expect(council.getByRole("button",{name:"Approve specialist review"})).toHaveCount(3);
  await expect(council.getByRole("status")).toContainText("Review pending");
  const pending=await command("status.refresh");
  expect(pending.jobs).toHaveLength(3);
  await council.getByRole("heading",{name:"Agent coordination"}).evaluate(el=>el.scrollIntoView({block:"start"}));
  console.log("QUANTUM_COUNCIL_PENDING_"+info.project.name+":"+ (await page.screenshot({type:"jpeg",quality:30})).toString("base64"));
  for(let i=0;i<3;i++){
    await council.getByRole("button",{name:"Approve specialist review"}).first().click();
    await expect(council.getByRole("button",{name:"Approve specialist review"})).toHaveCount(2-i);
  }
  const root=process.env.GW_SYNC_TEST_ROOT;
  if(!root)throw Error("Disposable fixture root required.");
  // A real separate CLI worker, sharing only the isolated test database.
  for(let i=0;i<3;i++)execFileSync(process.execPath,[path.join(process.cwd(),"scripts/operations/worker.mjs"),"--once"],
    {env:{...process.env,GW_SYNC_DATA_DIR:root,NEXUS_OPERATIONS_ENV:"test",NEXUS_WALLPAPER_EXPORT_DIR:""},timeout:15000});
  await council.getByRole("button",{name:"Refresh specialist review"}).click();
  await expect(council.getByRole("status")).toHaveText("Specialist review complete");
  await expect(council.getByText("Specialists identify competing tradeoffs",{exact:true})).toBeVisible();
  await expect(council.getByText("Baseline recommendation: steady")).toBeVisible();
  await expect(council.getByText("Preferred strategy: upside")).toBeVisible();
  await expect(council.getByText("Preferred strategy: lean")).toBeVisible();
  for(const d of await council.getByText("Review findings",{exact:true}).all())await d.click();
  await expect(council.getByText("paid: Additional spending blocked")).toBeVisible();
  await expect(council.getByText("Risk aversion 0: upside")).toBeVisible();
  const final=await command("status.refresh");
  expect(final.jobs).toHaveLength(3);
  expect(final.jobs.every((j:any)=>j.state==="completed"&&j.action==="research")).toBe(true);
  expect(final.quantumIntelligence.reviews[0].report.additionalSpendUsd).toBe(0);
  const graph=await (await page.request.get("/api/sync/agent-graph")).json();
  expect(graph.nodes.some((n:any)=>n.id==="ops:"+tenant+":quantum-coordinator")).toBe(true);
  expect(graph.nodes.filter((n:any)=>n.id.startsWith("ops:"+tenant+":")&&n.group==="subagent")).toHaveLength(3);
  expect(JSON.stringify(graph)).not.toContain("council-fixture-"+info.project.name);
  const bad=await council.evaluate(el=>{
    const b=el.getBoundingClientRect();
    return [...el.querySelectorAll("article,button,summary")].filter(x=>x.getBoundingClientRect().width>0)
      .map(x=>({left:x.getBoundingClientRect().left,right:x.getBoundingClientRect().right,height:x.getBoundingClientRect().height,tag:x.tagName}))
      .filter(r=>r.left<b.left-1||r.right>b.right+1||r.right>window.innerWidth+1||(r.tag==="BUTTON"&&r.height<43));
  });
  expect(bad).toEqual([]);
  await council.getByRole("heading",{name:"Combined advisory assessment"}).evaluate(el=>el.scrollIntoView({block:"start"}));
  console.log("QUANTUM_COUNCIL_RESULT_"+info.project.name+":"+ (await page.screenshot({type:"jpeg",quality:30})).toString("base64"));
});
