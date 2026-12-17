// Optional, zero-cost browser smoke test using installed Edge/Chromium.
import { chromium } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { Operations } from "../../lib/operations/store.mjs";
import { createSubagent } from "../../lib/operations/subagents.mjs";
import { createWallpaperProject,exportWallpaperGraph } from "../../lib/operations/wallpaper-export.mjs";
process.env.NEXUS_OPERATIONS_ENV="test";
const s=new Operations(mkdtempSync(path.join(tmpdir(),"nexus-wallpaper-browser-")));
const root=mkdtempSync(path.join(tmpdir(),"nexus-wallpaper-project-")),company="gulf-wing-cohosting";
let browser;
try{
  const a=s.tx(()=>createSubagent(s,company,{parentId:"client-acquisition",taskKey:"fixture-a",name:"Beacon Scout"},"fixture"));
  s.tx(()=>createSubagent(s,company,{parentId:a.id,taskKey:"fixture-b",name:"Harbor Liaison"},"fixture"));
  const initial=createWallpaperProject(s,root);
  const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  browser=await chromium.launch({headless:true,...(executablePath?{executablePath}:{})});
  const page=await browser.newPage({viewport:{width:1280,height:720}}),errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.join(root,"index.html")).toString());
  await page.waitForFunction(n=>document.querySelector("canvas")?.getAttribute("aria-label")?.includes(String(n)+" connected nodes"),initial.nodes);
  assert.match(await page.locator("#status").innerText(),/2 sub-agents.*test environment/);
  await page.getByRole("button",{name:"Pause motion"}).click();
  assert.equal(await page.locator("#motion").innerText(),"Resume motion");
  const next=s.tx(()=>createSubagent(s,company,{parentId:a.id,taskKey:"fixture-c",name:"Newly Named Agent"},"fixture"));
  exportWallpaperGraph(s,root);
  await page.waitForFunction(n=>document.querySelector("canvas")?.getAttribute("aria-label")?.includes(String(n)+" connected nodes"),initial.nodes+1,{timeout:20000});
  assert.equal(await page.evaluate(id=>window.NEXUS_AGENT_GRAPH.nodes.find(n=>n.id.endsWith(id)).label,next.id),"Newly Named Agent");
  if(process.env.NEXUS_WALLPAPER_SCREENSHOT)await page.screenshot({path:process.env.NEXUS_WALLPAPER_SCREENSHOT});
  assert.deepEqual(errors,[]);console.log("Wallpaper Chromium check passed; live fixture graph refreshed without reloading the page.");
}finally{await browser?.close();s.close();}
