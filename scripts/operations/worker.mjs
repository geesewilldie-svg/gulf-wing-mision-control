import { Operations } from "../../lib/operations/store.mjs";
import { runOnce } from "../../lib/operations/worker.mjs";
export { runOnce } from "../../lib/operations/worker.mjs";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { exportWallpaperGraph } from "../../lib/operations/wallpaper-export.mjs";

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const store = new Operations(),
    worker = "worker-" + randomUUID();
  let stopping = false;
  let lastWallpaper=0;
  for (const s of ["SIGINT", "SIGTERM"])
    process.on(s, () => {
      stopping = true;
    });
  console.log(
    "Nexus operations worker: local queue; zero paid providers. Ctrl+C stops this worker.",
  );
  do {
    await runOnce(store, worker);
    if(process.env.NEXUS_WALLPAPER_EXPORT_DIR&&Date.now()-lastWallpaper>=15000){
      lastWallpaper=Date.now();
      try{exportWallpaperGraph(store,process.env.NEXUS_WALLPAPER_EXPORT_DIR,lastWallpaper);}
      catch{console.warn("Local wallpaper export unavailable; verify the selected directory.");}
    }
    if (process.argv.includes("--once")) break;
    await new Promise((r) => setTimeout(r, 1000));
  } while (!stopping);
  store.close();
}
