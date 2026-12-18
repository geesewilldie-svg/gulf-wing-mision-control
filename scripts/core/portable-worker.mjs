import { readFileSync,lstatSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { verifyPortableBundle } from "../../lib/core/portable-integrity.mjs";

const root=fileURLToPath(new URL("../../",import.meta.url));
const [command,...args]=process.argv.slice(2);
const usage="Portable worker: verify | doctor --confirm-local-check [--show-models] | cert-check PRIVATE_IP CERT_FILE | heartbeat PRIVATE_IP PORT --confirm-owner-consent | once PRIVATE_IP PORT LOADED_MODEL --confirm-owner-consent | pipeline-once PRIVATE_IP PORT A|B --confirm-owner-consent";
function readCertificate(file){
  if(typeof file!=="string"||!file)throw Error("Certificate file required");
  const stat=lstatSync(file);
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size>65536)throw Error("Invalid certificate file");
  return readFileSync(file,"utf8");
}
try{
  const runtimeMajor=Number(process.versions.node.split(".")[0]);
  if(runtimeMajor<24)throw Error("Node 24 or newer required");
  const integrity=verifyPortableBundle(root);
  if(command==="verify"&&args.length===0){
    console.log(JSON.stringify(integrity,null,2));
  }else if(command==="doctor"&&args[0]==="--confirm-local-check"&&
    (args.length===1||(args.length===2&&args[1]==="--show-models"))){
    const {discoverLocalCapacity,discoverLoadedLocalModels}=await import("../../lib/core/local-capacity.mjs");
    const inventory=await discoverLocalCapacity(),loaded=await discoverLoadedLocalModels();
    const eligible=loaded.models.filter(model=>inventory.models.includes(model));
    const output={nodeMajor:runtimeMajor,platform:process.platform,architecture:process.arch,
      cpuThreads:inventory.cpuThreads,totalRamMiB:inventory.ram.totalMiB,freeRamMiB:inventory.ram.freeMiB,
      detectedGpuCount:inventory.gpus.length,largestReportedFreeGpuMiB:Math.max(0,...inventory.gpus.map(g=>g.freeMiB)),
      installedModelCount:inventory.models.length,loadedModelCount:loaded.models.length,localRuntimeReachable:loaded.reachable,
      toyCpuCandidate:inventory.ram.freeMiB>=512,alreadyLoadedInferenceCandidate:inventory.ram.freeMiB>=2048&&eligible.length>0,
      networkEnrollmentVerified:false,additionalProviderCostUSD:0};
    if(args[1]==="--show-models")output.localOwnerOnlyEligibleModelLabels=eligible;
    console.log(JSON.stringify(output,null,2));
  }else if(command==="cert-check"&&args.length===2){
    const {inspectPinnedServerCertificate}=await import("../../lib/core/private-worker-client.mjs");
    console.log(JSON.stringify({...inspectPinnedServerCertificate(args[0],readCertificate(args[1])),connected:false},null,2));
  }else if((command==="heartbeat"&&args.length===3&&args[2]==="--confirm-owner-consent")||
      (["once","pipeline-once"].includes(command)&&args.length===4&&args[3]==="--confirm-owner-consent")){
    if(!["test","staging"].includes(process.env.NEXUS_OPERATIONS_ENV)||process.env.NEXUS_TRUSTED_GRID_ENABLED!=="1")
      throw Error("Explicit test/staging private grid opt-in required");
    if(command!=="heartbeat"&&process.env.NEXUS_PRIVATE_JOBS_ENABLED!=="1")throw Error("Synthetic job opt-in required");
    if(command==="pipeline-once"&&process.env.NEXUS_PRIVATE_PIPELINE_ENABLED!=="1")throw Error("Separate pipeline opt-in required");
    // Owner must compare the server fingerprint using a separate trusted
    // communication channel. It must not come only from the received PEM.
    const expectedFingerprint=process.env.NEXUS_GRID_EXPECTED_FINGERPRINT;
    if(!expectedFingerprint)throw Error("Independently confirmed certificate fingerprint required");
    const {createPrivateWorkerClient,runPrivateWorkerOnce,runToyPipelineWorkerOnce}=await import("../../lib/core/private-worker-client.mjs");
    const client=createPrivateWorkerClient({host:args[0],port:Number(args[1]),cert:readCertificate(process.env.NEXUS_GRID_CERT_FILE),
      expectedFingerprint,token:process.env.NEXUS_PRIVATE_NODE_TOKEN,confirmedOwnerConsent:true});
    if(command==="heartbeat"){
      const {discoverLocalCapacity}=await import("../../lib/core/local-capacity.mjs");
      const report=await discoverLocalCapacity(),start=performance.now(),ack=await client.heartbeat(report);
      if(ack?.accepted!==true)throw Error("Heartbeat not accepted");
      console.log(JSON.stringify({accepted:true,roundTripMs:Math.round(performance.now()-start),expiresInMs:ack.expiresInMs,
        inventoryLabelsSent:true,jobClaimed:false,additionalProviderCostUSD:0},null,2));
    }else if(command==="once")console.log(JSON.stringify(await runPrivateWorkerOnce({client,approvedModel:args[2],confirmedOwnerConsent:true}),null,2));
    else console.log(JSON.stringify(await runToyPipelineWorkerOnce({client,approvedStage:args[2],confirmedOwnerConsent:true}),null,2));
  }else{console.error(usage);process.exitCode=1;}
}catch{console.error("Portable worker check rejected. Verify package integrity, runtime, flags, consent, certificate and credential. No automatic retry.");process.exitCode=1;}
