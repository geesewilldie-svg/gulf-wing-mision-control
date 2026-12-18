import { isIPv4 } from "node:net";

export const PRIVATE_CASE="arithmetic-v1";
export const PRIVATE_LEASE_MS=45000;
export const TOY_PIPELINE_CASE="fixed-two-layer-v1";
export const TOY_PIPELINE_LEASE_MS=30000;
export const TOY_PIPELINE_RAM_FLOOR=512;
export const LIMIT=16384;
export const MODEL=/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,119}$/;
export const TOKEN=/^[0-9a-f-]{36}\.[0-9a-f]{64}$/;
export const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const paths=Object.freeze({heartbeat:"/v1/nodes/heartbeat",claim:"/v1/nodes/claim-synthetic",finish:"/v1/nodes/finish-synthetic",
  claimStage:"/v1/nodes/claim-toy-stage",finishStage:"/v1/nodes/finish-toy-stage"});
export const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).sort().join("|")===[...keys].sort().join("|");
export function isPrivateGridAddress(host){
  if(typeof host!=="string"||!isIPv4(host))return false;
  const [a,b]=host.split(".").map(Number);
  return host==="127.0.0.1"||a===10||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||(a===100&&b>=64&&b<=127);
}
export async function boundedJSON(stream,limit=LIMIT){
  let size=0;const chunks=[];
  for await(const chunk of stream){
    const b=Buffer.from(chunk);size+=b.length;if(size>limit)throw Error("Body too large");chunks.push(b);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
