import { promises as fs } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { briefFile } from "./brief-store";
import { oauthConfig,GOOGLE_REDIRECT } from "./google-accounts";
import { withOperations } from "./agent-operations";
import { SyncError } from "./sync-store";
import { gmailOAuthStart,checkOAuthState,exchangeGmail,storeGmailConnection } from "@/lib/operations/acquisition-connection.mjs";
const pendingPath=()=>path.join(path.dirname(briefFile()),"acquisition-google-state-"+(process.env.NEXUS_OPERATIONS_ENV==="production"?"production":"staging")+".json");
export async function beginAcquisitionGoogle(tenant:string){
  const client=await oauthConfig();
  if(!client)throw new SyncError(409,"Configure the existing Google OAuth web client on this laptop first.");
  const profile=withOperations(s=>{
    if(s.environment==="test")throw new SyncError(409,"Live OAuth is disabled in test mode.");
    if(s.get(tenant,"acquisition-campaign","active")?.enabled)throw new SyncError(409,"Pause the acquisition campaign before reconnecting Gmail.");
    return s.tenant(tenant);
  });
  const {url,pending}=gmailOAuthStart(profile,client,GOOGLE_REDIRECT);
  const target=pendingPath(),temp=target+"."+randomBytes(8).toString("hex")+".tmp";
  await fs.mkdir(path.dirname(target),{recursive:true,mode:0o700});
  try{await fs.writeFile(temp,JSON.stringify(pending),{flag:"wx",mode:0o600});await fs.rename(temp,target);}
  finally{await fs.rm(temp,{force:true});}
  return {url,state:pending.state};
}
export async function finishAcquisitionGoogle(state:string,cookie:string,code:string){
  const target=pendingPath(),pending=JSON.parse(await fs.readFile(target,"utf8"));
  checkOAuthState(pending,state,cookie,code);
  // Atomic one-use claim. Concurrent callbacks cannot exchange the same code.
  const claimed=target+"."+state+".used";
  await fs.rename(target,claimed);
  try{
    const claimedPending=JSON.parse(await fs.readFile(claimed,"utf8"));
    checkOAuthState(claimedPending,state,cookie,code);
    const client=await oauthConfig();if(!client)throw Error();
    const credentials=await exchangeGmail(claimedPending,code,client,GOOGLE_REDIRECT);
    withOperations(s=>{if(s.environment==="test")throw Error();storeGmailConnection(s,claimedPending,credentials);});
  }finally{await fs.rm(claimed,{force:true});}
}
