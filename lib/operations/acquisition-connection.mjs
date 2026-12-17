import { createHash,randomBytes,timingSafeEqual } from "node:crypto";
import { GmailAcquisitionAdapter } from "./acquisition-gmail.mjs";
import { saveSecret } from "./vault.mjs";
import { OpsError,email } from "./csv.mjs";

export const GMAIL_REF="acquisition-gmail";
export const GMAIL_SCOPES=["https://www.googleapis.com/auth/gmail.readonly","https://www.googleapis.com/auth/gmail.send"];
const fail=()=>{throw new OpsError(409,"Gmail connection could not be verified. No campaign was enabled.");};
function equal(a,b){return typeof a==="string"&&typeof b==="string"&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));}
export function gmailOAuthStart(profile,client,redirect,at=Date.now()){
  if(!profile.mailbox||!client?.clientId||!client?.clientSecret)fail();
  const state=randomBytes(32).toString("hex"),verifier=randomBytes(48).toString("base64url");
  const pending={state,verifier,tenant:profile.id,mailbox:profile.mailbox,revision:profile.revision,expires:at+600000};
  const u=new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.search=new URLSearchParams({client_id:client.clientId,redirect_uri:redirect,response_type:"code",
    scope:"openid email "+GMAIL_SCOPES.join(" "),access_type:"offline",prompt:"consent select_account",
    state,code_challenge:createHash("sha256").update(verifier).digest("base64url"),code_challenge_method:"S256",login_hint:profile.mailbox});
  return {url:u.toString(),pending};
}
export function checkOAuthState(pending,state,cookie,code,at=Date.now()){
  if(!pending||! /^[a-f0-9]{64}$/.test(state)||!equal(state,cookie)||!equal(state,pending.state)||
    pending.expires<at||typeof code!=="string"||!code||code.length>4096)fail();
}
async function json(request,url,init){
  const r=await request(url,{...init,redirect:"error",signal:AbortSignal.timeout(8000)});
  if(!r.ok||!r.body)fail();
  const rd=r.body.getReader(),chunks=[];let size=0;
  try{while(true){const {done,value}=await rd.read();if(done)break;size+=value.byteLength;
    if(size>64000){await rd.cancel();fail();}chunks.push(Buffer.from(value));}
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));}finally{rd.releaseLock();}
}
export async function exchangeGmail(pending,code,client,redirect,request=fetch){
  const result=await json(request,"https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},
    body:new URLSearchParams({client_id:client.clientId,client_secret:client.clientSecret,grant_type:"authorization_code",code,redirect_uri:redirect,code_verifier:pending.verifier})});
  const scopes=typeof result.scope==="string"?result.scope.split(" "):[];
  if(!GMAIL_SCOPES.every(scope=>scopes.includes(scope))||typeof result.access_token!=="string"||!result.access_token||
    typeof result.refresh_token!=="string"||!result.refresh_token||result.refresh_token.length>4000)fail();
  const headers={Authorization:"Bearer "+result.access_token};
  const user=await json(request,"https://openidconnect.googleapis.com/v1/userinfo",{headers});
  const gmail=await json(request,"https://gmail.googleapis.com/gmail/v1/users/me/profile",{headers});
  if(user.email_verified!==true||email(user.email)!==pending.mailbox||email(gmail.emailAddress)!==pending.mailbox)fail();
  return {clientId:client.clientId,clientSecret:client.clientSecret,refreshToken:result.refresh_token};
}
export function storeGmailConnection(store,pending,credentials){
  store.tx(()=>{
    const profile=store.tenant(pending.tenant);
    if(profile.revision!==pending.revision||profile.mailbox!==pending.mailbox)fail();
    // Connecting a mailbox never authorizes or starts a campaign.
    // Do not silently replace credentials of a currently active campaign.
    if(store.get(pending.tenant,"acquisition-campaign","active")?.enabled)fail();
    saveSecret(store,pending.tenant,GMAIL_REF,JSON.stringify(credentials));
  });
}
export function acquisitionConnectionState(store,tenant,env=process.env){
  const profile=store.tenant(tenant),port=Number(env.GW_NEXUS_SEARXNG_PORT);
  return {environment:store.environment,mailboxConfigured:!!profile.mailbox,
    gmailCredential:!!store.get(tenant,"credential",GMAIL_REF),credentialRef:GMAIL_REF,
    dispatchEnabled:store.environment!=="test"&&env.NEXUS_ACQUISITION_LIVE==="enabled",
    searchConfigured:env.NEXUS_ACQUISITION_SEARCH==="enabled"&&Number.isInteger(port)&&port>=1024&&port<=65535,
    campaignEnabled:store.get(tenant,"acquisition-campaign","active")?.enabled===true,budget:0};
}
export async function probeMailbox(adapter,expected){
  try{return {gmail:await adapter.profile()===expected?"verified":"sender-mismatch",sent:0};}
  catch{return {gmail:"unavailable",sent:0};}
}
export function prepareMailboxProbe(store,tenant){
  const profile=store.tenant(tenant);if(!profile.mailbox)fail();
  return {adapter:GmailAcquisitionAdapter.fromVault(store,tenant,GMAIL_REF),expected:profile.mailbox};
}
export async function probeSearch(env=process.env,request=fetch){
  const port=Number(env.GW_NEXUS_SEARXNG_PORT);
  if(env.NEXUS_ACQUISITION_SEARCH!=="enabled"||!Number.isInteger(port)||port<1024||port>65535)return {search:"configuration-required"};
  try{
    const result=await json(request,"http://127.0.0.1:"+port+"/search?q=SearXNG&format=json",{});
    return {search:Array.isArray(result.results)?"verified":"invalid-response"};
  }catch{return {search:"unavailable"};}
}
