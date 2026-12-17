import { readFileSync,writeFileSync,renameSync,existsSync,lstatSync,realpathSync,mkdirSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { portfolioAgentGraph } from "./agent-graph.mjs";

function directory(target) {
  if(!path.isAbsolute(target)) throw Error("Wallpaper directory must be an absolute local path.");
  const root=realpathSync.native(target);
  if(!lstatSync(root).isDirectory()) throw Error("Wallpaper export directory is not available.");
  return root;
}
function atomic(root,name,content) {
  const target=path.join(root,name);
  if(existsSync(target)&&(!lstatSync(target).isFile()||lstatSync(target).isSymbolicLink()))
    throw Error("Wallpaper output must be a regular local file.");
  const temp=path.join(root,"."+name+"."+randomUUID()+".tmp");
  writeFileSync(temp,content,{flag:"wx",mode:0o600});
  renameSync(temp,target);
}
export function exportWallpaperGraph(store,target,at=Date.now()) {
  const root=directory(target);
  const graph=portfolioAgentGraph(store,at);
  const data=JSON.stringify(graph).replace(/</g,"\\u003c").replace(/\u2028/g,"\\u2028").replace(/\u2029/g,"\\u2029");
  atomic(root,"agent-graph.js","window.NEXUS_AGENT_GRAPH="+data+";\n");
  return {nodes:graph.nodes.length,environment:graph.environment,generatedAt:graph.generatedAt};
}
// Generates a self-contained classic-script project: local file/WebView2 does
// not need a server, secret, remote CDN, module loader or CORS relaxation.
export function createWallpaperProject(store,target) {
  if(!path.isAbsolute(target)) throw Error("Wallpaper directory must be absolute.");
  if(!existsSync(target)) mkdirSync(target,{recursive:true});
  const root=directory(target);
  const source=readFileSync(new URL("../../public/neural-agent-network.mjs",import.meta.url),"utf8");
  const html=readFileSync(new URL("./wallpaper-template.html",import.meta.url),"utf8");
  atomic(root,"neural-renderer.js",source.replace(/^export /gm,""));
  atomic(root,"index.html",html);
  atomic(root,"LivelyInfo.json",JSON.stringify({
    AppVersion:"2.0.0.0",Title:"NEXUS Core · Neural Agent Network",
    Desc:"Local NEXUS registry and delegated agent visualization",Author:"Gulf Wing Technologies",
    Type:1,FileName:"index.html",IsAbsolutePath:false
  },null,2));
  return exportWallpaperGraph(store,root);
}
