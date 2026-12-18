import { copyFileSync,mkdirSync,readFileSync,writeFileSync,constants } from "node:fs";
import { fileURLToPath,pathToFileURL } from "node:url";
import path from "node:path";
import { PORTABLE_FILES,fileSha256,verifyPortableBundle } from "../../lib/core/portable-integrity.mjs";

const source=fileURLToPath(new URL("../../",import.meta.url));
export function buildPortableWorkerBundle(destination){
  if(typeof destination!=="string"||!destination.trim())throw Error("Explicit new destination required");
  const root=path.resolve(destination);
  // Fail if it already exists: do not overwrite an owner's existing files.
  mkdirSync(root);
  const files=[];
  for(const p of PORTABLE_FILES){
    const from=path.join(source,p==="README.md"?"docs/nexus-portable-worker-readme.md":p),to=path.join(root,p);
    mkdirSync(path.dirname(to),{recursive:true});
    copyFileSync(from,to,constants.COPYFILE_EXCL);
    const data=readFileSync(to);
    files.push({path:p,size:data.length,sha256:fileSha256(data)});
  }
  writeFileSync(path.join(root,"manifest.json"),JSON.stringify({version:1,files},null,2)+"\n",{flag:"wx",mode:0o600});
  return verifyPortableBundle(root);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    if(process.argv.length!==4||process.argv[3]!=="--confirm-build")throw Error("Usage: node scripts/core/worker-bundle.mjs NEW_DIRECTORY --confirm-build");
    console.log(JSON.stringify(buildPortableWorkerBundle(process.argv[2]),null,2));
  }catch{console.error("Portable worker build rejected; use an explicit new destination directory.");process.exitCode=1;}
}
