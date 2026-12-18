import { test,expect } from "@playwright/test";

test("paired views show complete named hierarchy and refresh without reload; displays only read graph",async({page,context,playwright,baseURL},info)=>{
  const tenant="gulf-wing-cohosting",code=process.env.GW_SYNC_TEST_CODE;
  const pair=await page.request.post("/api/sync/session",{data:{code,role:"controller"}});expect(pair.status()).toBe(200);
  const name="Beacon "+info.project.name,childName="Harbor "+info.project.name;
  const root=await page.request.post("/api/sync/operations",{data:{op:"subagent.create",tenant,parentId:"client-acquisition",taskKey:"graph-root-"+info.project.name,name}});
  expect(root.ok()).toBe(true);const parent=(await root.json()).agents.find((x:any)=>x.name===name);
  const child=await page.request.post("/api/sync/operations",{data:{op:"subagent.create",tenant,parentId:parent.id,taskKey:"graph-child-"+info.project.name,name:childName}});
  expect(child.ok()).toBe(true);const nested=(await child.json()).agents.find((x:any)=>x.name===childName);
  const response=await page.request.get("/api/sync/agent-graph");expect(response.ok()).toBe(true);const graph=await response.json();
  expect(graph.edges).toContainEqual({source:"ops:"+tenant+":"+parent.id,target:"ops:"+tenant+":"+nested.id,type:"delegates"});
  const anon=await playwright.request.newContext({baseURL});expect((await anon.get("/api/sync/agent-graph")).status()).toBe(401);
  const display=await playwright.request.newContext({baseURL});await display.post("/api/sync/session",{data:{code,role:"display"}});
  expect((await display.get("/api/sync/agent-graph")).status()).toBe(200);
  expect((await display.get("/api/sync/operations/acquisition-connection?tenant="+tenant)).status()).toBe(403);
  expect((await display.get("/api/sync/operations")).status()).toBe(403);await anon.dispose();await display.dispose();
  await page.emulateMedia({reducedMotion:"reduce"});await page.goto("/");
  for(const mode of ["Core","Galaxy","Graph"]){
    await page.getByRole("button",{name:mode,exact:true}).click();
    const section=page.getByRole("region",{name:mode+" agent network"});
    await expect(section.getByRole("img")).toBeVisible({timeout:20000});
    await section.getByRole("textbox",{name:"Find an agent"}).fill("Campaign Copy Strategist");
    await expect(section.getByRole("button",{name:/Campaign Copy Strategist.*Gulf Wing Cohosting/})).toBeVisible();
    await section.getByRole("textbox",{name:"Find an agent"}).fill("");
    await section.getByRole("textbox",{name:"Find an agent"}).fill(childName);
    await expect(section.getByRole("button",{name:new RegExp(childName)})).toBeVisible();
    await section.getByRole("button",{name:new RegExp(childName)}).click();
    await expect(section.locator(".neural-registry-detail")).toContainText(childName);
    await section.getByRole("textbox",{name:"Find an agent"}).fill("");
  }
  const nextName="Fresh named "+info.project.name;
  const next=await page.request.post("/api/sync/operations",{data:{op:"subagent.create",tenant,parentId:parent.id,taskKey:"graph-fresh-"+info.project.name,name:nextName}});expect(next.ok()).toBe(true);
  await page.getByRole("region",{name:"Graph agent network"}).getByRole("textbox",{name:"Find an agent"}).fill(nextName);
  await expect(page.getByRole("button",{name:new RegExp(nextName)})).toBeVisible({timeout:15000});
});
