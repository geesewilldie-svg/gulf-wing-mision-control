import { test, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { reaCatalogExchange } from "../lib/server/rea-protocol";
const script = `
const rl=require('node:readline').createInterface({input:process.stdin});
const names=['list_browser_targets','inspect_web_page','capture_web_screenshot','analyze_web_bundle','observe_web_session','compare_web_captures'];
rl.on('line',line=>{const m=JSON.parse(line);const send=(id,result)=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,result})+'\\n');
 if(m.method==='initialize')send(1,{protocolVersion:'2025-06-18',serverInfo:{name:'rea',version:'6.10.1'}});
 if(m.method==='tools/list')send(2,{tools:names.map(name=>({name,inputSchema:{type:'object'}}))});
 if(m.method==='tools/call'){process.stderr.write('inspection-attempted\\n');if(process.argv[1]==='exit')process.exit(1);if(process.argv[1]==='error')send(3,{isError:true,content:[{type:'text',text:'private fixture error'}]});}
});`;
const inspection = {
  endpoint: "http://127.0.0.1:1",
  targetId: "a".repeat(32),
  url: "http://127.0.0.1:1/fixture",
  origin: "http://127.0.0.1:1",
  title: "Owned fixture",
};
test("rejected/unclean inspection results report possible tool execution without retry", async () => {
  for (const mode of ["error", "exit"]) {
    const child = spawn(process.execPath, ["-e", script, mode], {
      stdio: "pipe",
    });
    let trace = "";
    child.stderr.on("data", (chunk) => (trace += String(chunk)));
    const error = await reaCatalogExchange(
      child,
      new AbortController().signal,
      inspection,
    ).catch((error) => error);
    expect(error.message).toContain("tool execution may have occurred");
    expect(error.message).not.toContain("No browser tool was called");
    expect(error.message).not.toContain("private fixture error");
    expect(trace.trim().split("\n")).toEqual(["inspection-attempted"]);
    expect(child.exitCode !== null || child.signalCode !== null).toBe(true);
  }
});
test("cancellation after inspection dispatch preserves uncertainty and closes process", async () => {
  const child = spawn(process.execPath, ["-e", script, "hang"], {
    stdio: "pipe",
  });
  const controller = new AbortController();
  let attempts = 0;
  child.stderr.on("data", (chunk) => {
    if (String(chunk).includes("inspection-attempted")) {
      attempts++;
      controller.abort();
    }
  });
  const error = await reaCatalogExchange(
    child,
    controller.signal,
    inspection,
  ).catch((error) => error);
  expect(error.message).toContain("cancelled");
  expect(error.message).toContain("tool execution may have occurred");
  expect(error.message).not.toContain("No browser tool was called");
  expect(attempts).toBe(1);
  expect(child.exitCode !== null || child.signalCode !== null).toBe(true);
});
