import { Operations } from "../../lib/operations/store.mjs";
import { createWallpaperProject,exportWallpaperGraph } from "../../lib/operations/wallpaper-export.mjs";
import path from "node:path";
const target=process.argv[2];
if(!target||!path.isAbsolute(target)){
  console.error("Pass an absolute local wallpaper project directory.");process.exitCode=1;
}else{
  const store=new Operations();
  try{
    const result=process.argv.includes("--refresh")?exportWallpaperGraph(store,target):createWallpaperProject(store,target);
    console.log(JSON.stringify(result));
  }finally{store.close()}
}
