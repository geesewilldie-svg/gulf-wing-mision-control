import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";

const names = ["GPT", "Claude", "Obsidian", "Codex", "Gemini", "Copilot"];

test("all six wallpaper markers stay visible, selectable and separated in Core and Graph", async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const providerRequests: string[] = [];
  page.on("request", request => {
    if (/\/api\/sync\/(nexus|worker)(?:\?|$)/.test(request.url()) && request.method() === "POST") providerRequests.push(request.url());
  });
  await page.goto("/");
  const constellation = page.getByRole("group", { name: "Agent constellation", exact: true });
  const details = page.getByLabel("Selected agent details", { exact: true });
  for (const mode of ["Core", "Graph"]) {
    await page.getByRole("button", { name: mode, exact: true }).click();
    await expect(constellation.getByRole("button")).toHaveCount(6);
    for (const name of names) {
      const marker = constellation.getByRole("button", { name: new RegExp(`^${name} `) });
      await expect(marker).toBeVisible();
      await marker.focus();
      await page.keyboard.press("Enter");
      await expect(marker).toHaveAttribute("aria-pressed", "true");
      await expect(details.getByRole("heading", { name, exact: true })).toBeVisible();
      await expect(details).toContainText("All agent activity is simulated.");
    }
    const geometry = await constellation.evaluate(group => {
      const stage = group.closest(".holo-stage")!.getBoundingClientRect();
      const boxes = [...group.querySelectorAll("button")].map(b => {
        const r = b.getBoundingClientRect();
        return { left:r.left-stage.left, top:r.top-stage.top, right:r.right-stage.left, bottom:r.bottom-stage.top, width:r.width, height:r.height };
      });
      return { width:stage.width, height:stage.height, boxes };
    });
    for (const box of geometry.boxes) {
      expect(box.width).toBeGreaterThanOrEqual(44); expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.left).toBeGreaterThanOrEqual(-1); expect(box.top).toBeGreaterThanOrEqual(-1);
      expect(box.right).toBeLessThanOrEqual(geometry.width+1); expect(box.bottom).toBeLessThanOrEqual(geometry.height+1);
    }
    for (let a=0;a<geometry.boxes.length;a++) for(let b=a+1;b<geometry.boxes.length;b++) {
      const one=geometry.boxes[a],two=geometry.boxes[b];
      expect(one.left<two.right&&one.right>two.left&&one.top<two.bottom&&one.bottom>two.top, `Markers ${names[a]} and ${names[b]} overlap`).toBe(false);
    }
    const directory=path.resolve("artifacts/orbit-roster"); await fs.mkdir(directory,{recursive:true});
    await page.locator(".holo-stage").screenshot({path:path.join(directory,`${info.project.name}-${mode.toLowerCase()}.png`)});
  }
  await expect(page.getByText("06 DEMO AGENT NODES",{exact:true})).toBeVisible();
  expect(providerRequests).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test("Gemini, Copilot and Obsidian selections and demo missions survive reload without changing provider setup",async({page})=>{
  await page.goto("/");
  for(const name of ["Gemini","Copilot","Obsidian"]){
    const marker=page.getByRole("group",{name:"Agent constellation",exact:true}).getByRole("button",{name:new RegExp(`^${name} `)});
    await marker.click();
    await page.getByRole("button",{name:"Assign demo mission",exact:true}).click();
    await expect(page.getByLabel("Demo agent")).toHaveValue(name);
    await page.getByLabel("Mission title",{exact:true}).fill(`${name} roster fixture`);
    await page.getByRole("button",{name:"Create demo mission",exact:true}).click();
    await expect(page.getByRole("heading",{name:`${name} roster fixture`,exact:true})).toBeVisible();
    await page.reload();
    await expect(page.getByRole("group",{name:"Agent constellation",exact:true}).getByRole("button",{name:new RegExp(`^${name} `)})).toHaveAttribute("aria-pressed","true");
    await expect(page.getByRole("heading",{name:`${name} roster fixture`,exact:true})).toBeVisible();
  }
});

test("the same six markers fit display and ScreenPad surfaces",async({page},info)=>{
  await page.emulateMedia({reducedMotion:"reduce"});
  for(const route of ["/display","/screenpad"]){
    await page.goto(route);
    const group=page.getByRole("group",{name:"Agent constellation",exact:true});
    await expect(group.getByRole("button")).toHaveCount(6);
    const boxes=await group.evaluate(g=>{
      const parent=g.closest(".holo-stage")!.getBoundingClientRect();
      return [...g.querySelectorAll("button")].map(b=>{const r=b.getBoundingClientRect();return {left:r.left-parent.left,top:r.top-parent.top,right:r.right-parent.left,bottom:r.bottom-parent.top,width:parent.width,height:parent.height};});
    });
    for(const box of boxes){expect(box.left).toBeGreaterThanOrEqual(-1);expect(box.top).toBeGreaterThanOrEqual(-1);expect(box.right).toBeLessThanOrEqual(box.width+1);expect(box.bottom).toBeLessThanOrEqual(box.height+1);}
    for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++){const a=boxes[i],b=boxes[j];expect(a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top,route+" overlapping markers").toBe(false);}
    await page.locator(".holo-stage").screenshot({path:path.resolve("artifacts/orbit-roster",`${info.project.name}-${route.slice(1)}.png`)});
  }
});
