// A non-executing arithmetic estimate, not a GPU sharder or deployment gate.
// Official published metadata observed 2026-12-18, not a live model manifest.
const MIB=1048576,GIB=1024*MIB;
const MODELS=Object.freeze({
  "deepseek-v4-pro":Object.freeze({label:"DeepSeek V4 Pro",parameters:1600000000000,activeParameters:49000000000,
    archiveBytes:865000000000,planningBaseBytes:960000000000,
    basis:"Official repository size; higher approximate checkpoint estimate from vLLM deployment recipe",
    repository:"https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro/tree/main",
    recipe:"https://recipes.vllm.ai/deepseek-ai/DeepSeek-V4-Pro"}),
  "deepseek-v4-flash":Object.freeze({label:"DeepSeek V4 Flash",parameters:284000000000,activeParameters:13000000000,
    archiveBytes:160000000000,planningBaseBytes:160000000000,
    basis:"Official repository size used as a rough planning basis",
    repository:"https://huggingface.co/deepseek-ai/DeepSeek-V4-Flash/tree/main",
    recipe:null}),
});
const HEADROOM=1.25;
const validCount=v=>Number.isSafeInteger(v)&&v>=0;
export function estimateGridCapacity(modelId,status){
  if(typeof modelId!=="string"||!Object.hasOwn(MODELS,modelId))throw Error("Unrecognized published model");
  const spec=MODELS[modelId],usable=status?.enabled===true&&status?.stateAvailable===true&&
    ["recent","gpuReportingNodes","reportedGpuCount","totalReportedFreeGpuMiB","largestFreeGpuMiB"].every(k=>validCount(status[k]))&&
    status.gpuReportingNodes<=status.recent&&status.reportedGpuCount>=status.gpuReportingNodes&&status.reportedGpuCount<=status.gpuReportingNodes*16&&
    status.largestFreeGpuMiB<=status.totalReportedFreeGpuMiB&&
    status.totalReportedFreeGpuMiB<=status.reportedGpuCount*2097152&&
    status.totalReportedFreeGpuMiB<=status.reportedGpuCount*status.largestFreeGpuMiB;
  const rawFourBitBytes=spec.parameters/2;
  const budgetBytes=Math.ceil(spec.planningBaseBytes*HEADROOM);
  const targetMiB=Math.ceil(budgetBytes/MIB);
  const free=usable?status.totalReportedFreeGpuMiB:0;
  const largest=usable?status.largestFreeGpuMiB:0;
  const result=usable?
    status.gpuReportingNodes===0?"no-recent-gpu-reports":
      free<targetMiB?"below-arithmetic-planning-budget":"arithmetic-capacity-only":
    "inventory-unavailable-or-disabled";
  return {model:spec.label,metadataDate:"2026-12-18",totalParameters:spec.parameters,activeParameters:spec.activeParameters,
    rawFourBitBytes,officialRepositoryBytes:spec.archiveBytes,planningBaseBytes:spec.planningBaseBytes,
    planningHeadroomPercent:25,estimatedPlanningBytes:budgetBytes,estimatedPlanningMiB:targetMiB,
    reportedRecentGpuNodes:usable?status.gpuReportingNodes:0,reportedGpuCount:usable?status.reportedGpuCount:0,
    reportedAggregateFreeGpuMiB:free,largestReportedFreeGpuMiB:largest,
    aggregateDeficitMiB:Math.max(0,targetMiB-free),
    idealizedFullyFreeGpuCounts:[8,12,16,24,48,80,141].map(gib=>({gpuGiB:gib,count:Math.ceil(budgetBytes/(gib*GIB))})),
    status:result,deployable:false,execution:false,additionalProviderCostUSD:0,
    basis:spec.basis,sources:[spec.repository,spec.recipe].filter(Boolean),
    blockers:["No compatible model-sharding backend verified on enrolled hardware",
      "No verified cross-device bandwidth, latency or interconnect topology","Reported capacity is self-reported and may change",
      "No model-specific KV cache, expert placement, runtime, storage or quantization validation"],
    note:"Aggregate VRAM is only an arithmetic resource estimate. It is not a single memory device or proof a model can run."};
}
