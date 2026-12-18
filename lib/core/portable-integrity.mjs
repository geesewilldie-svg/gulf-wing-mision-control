import { readFileSync,lstatSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";

// Exact distributable allowlist: never include a coordinator, database,
// private key, token, installed model, machine inventory or user data.
export const PORTABLE_FILES=Object.freeze([
  "README.md",
  "lib/core/private-grid-protocol.mjs",
  "lib/core/private-worker-client.mjs",
  "lib/core/local-capacity.mjs",
  "lib/core/toy-pipeline-stage-a.mjs",
  "lib/core/toy-pipeline-stage-b.mjs",
  "lib/core/portable-integrity.mjs",
  "scripts/core/portable-worker.mjs",
]);
export const fileSha256=data=>createHash("sha256").update(data).digest("hex");
function checkedFile(root,relative,maxBytes=1048576){
  let current=root;
  const base=lstatSync(root);
  if(!base.isDirectory()||base.isSymbolicLink())throw Error("Invalid portable package root");
  const parts=relative.split("/");
  for(let i=0;i<parts.length;i++){
    current=path.join(current,parts[i]);const info=lstatSync(current);
    if(info.isSymbolicLink()||(i<parts.length-1?!info.isDirectory():!info.isFile()||info.size>maxBytes))throw Error("Invalid portable package file");
  }
  return readFileSync(current);
}
// Integrity check for accidental corruption, not a signed software release
// or proof of publisher authenticity. Obtain the package from a trusted source.
export function verifyPortableBundle(root){
  const base=path.resolve(root),manifest=JSON.parse(checkedFile(base,"manifest.json",32768).toString("utf8"));
  if(manifest?.version!==1||!Array.isArray(manifest.files)||manifest.files.length!==PORTABLE_FILES.length)
    throw Error("Invalid portable package manifest");
  const names=new Set(manifest.files.map(entry=>entry?.path));
  if(names.size!==PORTABLE_FILES.length||!PORTABLE_FILES.every(p=>names.has(p)))throw Error("Unexpected portable package files");
  for(const p of PORTABLE_FILES){
    const entry=manifest.files.find(f=>f.path===p),data=checkedFile(base,p);
    if(!Number.isSafeInteger(entry.size)||entry.size!==data.length||typeof entry.sha256!=="string"||entry.sha256!==fileSha256(data))
      throw Error("Portable package integrity check failed");
  }
  return {verified:true,files:PORTABLE_FILES.length,manifestVersion:1,signed:false};
}
