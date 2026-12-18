import { test,expect } from "@playwright/test";
import { createServer,type Server } from "node:http";

const tenant="gulf-wing-cohosting";
const candidates=[
  {key:"checklist-first",summary:"Use the existing crew and checklist; scores are hypothetical.",costUsd:0,resources:2,scenarios:[{probability:0.5,score:72},{probability:0.5,score:84}]},
  {key:"flexible-assignment",summary:"Rearrange existing crew assignments; outcomes are assumptions.",costUsd:0,resources:3,scenarios:[{probability:0.5,score:40},{probability:0.5,score:100}]},
  {key:"paid-tool",summary:"Hypothetical paid tool, not permitted by the zero-cost budget.",costUsd:1,resources:1,scenarios:[{probability:1,score:100}]}
];
test("Local AI generates a proposal, requires review, records provenance, and remains responsive",async({page,playwright,baseURL},info)=>{
  test.skip(process.env.GW_QUANTUM_BROWSER_FIXTURE!=="1","Only run the loopback model fixture on explicitly isolated CI.");
  const requests:any[]=[];
  let server:Server|undefined;
  try{
    // Never replace or connect to a real model service. A conflicting port fails the fixture.
    server=createServer((req,res)=>{
      if(req.method==="GET"&&req.url==="/api/tags"){
        res.writeHead(200,{"content-type":"application/json"}).end(JSON.stringify({models:[{name:"fixture-quantum-model"}]}));return;
      }
      if(req.method!=="POST"||req.url!=="/api/chat"){res.writeHead(404).end();return;}
      const chunks:Buffer[]=[];
      req.on("data",c=>chunks.push(Buffer.from(c)));
      req.on("end",()=>{
        try{
          requests.push(JSON.parse(Buffer.concat(chunks).toString("utf8")));
          res.writeHead(200,{"content-type":"application/json"}).end(JSON.stringify({
            model:"fixture-quantum-model",done:true,done_reason:"stop",message:{content:JSON.stringify({candidates})}
          }));
        }catch{res.writeHead(400).end();}
      });
    });
    await new Promise<void>((resolve,reject)=>{server!.once("error",reject);server!.listen(11434,"127.0.0.1",resolve);});
    const pair=await page.request.post("/api/sync/session",{data:{code:process.env.GW_SYNC_TEST_CODE,role:"controller"}});
    expect(pair.ok()).toBeTruthy();
    const display=await playwright.request.newContext({baseURL});
    expect((await display.post("/api/sync/session",{data:{code:process.env.GW_SYNC_TEST_CODE,role:"display"}})).ok()).toBeTruthy();
    expect((await display.post("/api/sync/operations",{data:{op:"quantum.propose",tenant}})).status()).toBe(403);
    await display.dispose();
    expect((await page.request.post("/api/sync/operations",{headers:{Origin:"https://foreign.example"},data:{op:"quantum.propose",tenant}})).status()).toBe(403);
    expect(requests).toHaveLength(0);

    await page.emulateMedia({reducedMotion:"reduce"});
    await page.goto("/nexus");
    await page.getByRole("button",{name:"Sales & Agents",exact:true}).click();
    await page.getByRole("button",{name:"Quantum Intelligence",exact:true}).click();
    const panel=page.getByRole("region",{name:"Quantum Intelligence control panel"});
    await expect(panel.getByRole("heading",{name:"Quantum Intelligence",exact:true})).toBeVisible();
    const initial=(await (await page.request.get("/api/sync/operations")).json()).quantumIntelligence;
    await panel.getByLabel("Objective ID").fill("ai-quantum-fixture-"+info.project.name);
    await panel.getByText("Generate strategies with NEXUS AI",{exact:true}).click();
    await panel.getByLabel("Decision goal").fill("Compare existing crew workflows without additional cost.");
    await panel.getByLabel("Outcome measure (score 0–100)").fill("Guest-ready quality");
    await panel.getByLabel("Resource unit").fill("crew-hours");
    await panel.getByRole("button",{name:"Generate local AI draft"}).click();
    const review=panel.getByRole("article",{name:"Local AI draft review"});
    await expect(review.getByRole("heading",{name:"Local AI draft — review required"})).toBeVisible({timeout:20000});
    expect(requests).toHaveLength(1);
    expect(requests[0].model).toBe("fixture-quantum-model");
    expect(requests[0].options.num_predict).toBe(768);
    expect(requests[0].messages).toHaveLength(2);
    expect(requests[0].messages[1].content).toContain("Guest-ready quality");
    await expect(panel.getByLabel("Strategy 1 ID")).toHaveValue("checklist-first");
    const afterProposal=(await (await page.request.get("/api/sync/operations")).json()).quantumIntelligence;
    expect(afterProposal.runCount).toBe(initial.runCount);
    expect(afterProposal.proposalCount).toBe(initial.proposalCount+1);
    const proposal=afterProposal.recentProposals.find((p:any)=>p.input.objective==="ai-quantum-fixture-"+info.project.name);
    expect(proposal.status).toBe("awaiting-review");
    expect((await page.request.post("/api/sync/operations",{data:{op:"quantum.evaluate",tenant,proposalId:proposal.id,input:proposal.input,operatorReviewed:false}})).status()).toBe(400);

    await expect(panel.getByRole("button",{name:"Evaluate strategies"})).toBeDisabled();
    const check=panel.getByLabel("I reviewed these AI-generated estimates, including every cost and probability.");
    await check.check();
    await expect(panel.getByRole("button",{name:"Evaluate strategies"})).toBeEnabled();
    await panel.getByLabel("Risk aversion (0–1)").fill("0.8");
    await expect(check).not.toBeChecked();
    await expect(panel.getByRole("button",{name:"Evaluate strategies"})).toBeDisabled();
    await check.check();
    await review.evaluate(el=>el.scrollIntoView({block:"start"}));
    console.log("QUANTUM_AI_REVIEW_"+info.project.name+":"+(await page.screenshot({type:"jpeg",quality:35,scale:"css"})).toString("base64"));
    const geometry=await panel.evaluate(el=>{
      const right=el.getBoundingClientRect().right,left=el.getBoundingClientRect().left;
      return [...el.querySelectorAll("input,textarea,select,button,summary,.quantum-candidate,.quantum-recommendation")]
        .filter(x=>x.getBoundingClientRect().width>0)
        .map(x=>({left:x.getBoundingClientRect().left,right:x.getBoundingClientRect().right,tag:x.tagName,
          height:x.getBoundingClientRect().height,type:x.getAttribute("type")||""}))
        .filter(r=>r.left<left-1||r.right>right+1||r.right>window.innerWidth+1||
          ((r.tag==="INPUT"||r.tag==="BUTTON"||r.tag==="SELECT"||r.tag==="SUMMARY")&&r.type!=="checkbox"&&r.height<43));
    });
    expect(geometry).toEqual([]);
    await panel.getByRole("button",{name:"Evaluate strategies"}).click();
    const result=panel.getByRole("region",{name:"Quantum evaluation results"});
    await expect(result.locator(".quantum-recommended-value")).toHaveText("checklist-first",{timeout:20000});
    await expect(result.getByText(/Source: Local AI, operator-reviewed/)).toContainText("fixture-quantum-model");
    await expect(result.getByRole("heading",{name:"paid-tool · Blocked: additional spending"})).toBeVisible();
    const after=(await (await page.request.get("/api/sync/operations")).json()).quantumIntelligence;
    const run=after.recentRuns.find((r:any)=>r.provenance?.proposalId===proposal.id);
    expect(run.source).toBe("local-ai-reviewed");expect(run.provenance.inputEdited).toBe(true);
    expect(after.runCount).toBe(initial.runCount+1);
    expect(requests).toHaveLength(1);
    expect((await page.request.post("/api/sync/operations",{data:{op:"quantum.evaluate",tenant,proposalId:proposal.id,input:proposal.input,operatorReviewed:true}})).status()).toBe(409);
    await result.getByText(/Source: Local AI, operator-reviewed/).evaluate(el=>el.scrollIntoView({block:"start"}));
    console.log("QUANTUM_AI_RESULT_"+info.project.name+":"+(await page.screenshot({type:"jpeg",quality:35,scale:"css"})).toString("base64"));
    const graph=await (await page.request.get("/api/sync/agent-graph")).json();
    expect(JSON.stringify(graph)).not.toContain("ai-quantum-fixture-"+info.project.name);
  }finally{
    if(server?.listening)await new Promise<void>((resolve,reject)=>server!.close(err=>err?reject(err):resolve()));
  }
});
