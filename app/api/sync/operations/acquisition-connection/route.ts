import { authorized,sameOrigin,response,failure,readBody,SyncError } from "@/lib/server/sync-store";
import { withOperations } from "@/lib/server/agent-operations";
import { beginAcquisitionGoogle } from "@/lib/server/acquisition-google";
import { oauthConfig,GOOGLE_REDIRECT } from "@/lib/server/google-accounts";
import { acquisitionConnectionState,prepareMailboxProbe,probeMailbox,probeSearch } from "@/lib/operations/acquisition-connection.mjs";
import { id,OpsError } from "@/lib/operations/csv.mjs";
export const runtime="nodejs";export const dynamic="force-dynamic";
const fail=(e:unknown)=>failure(e instanceof OpsError?new SyncError(e.status,e.message):e);
export async function GET(request:Request){try{
  await authorized(request,true);const tenant=id(new URL(request.url).searchParams.get("tenant"));
  return response({...withOperations(s=>acquisitionConnectionState(s,tenant)),oauthClientConfigured:!!await oauthConfig()});
}catch(e){return fail(e);}}
export async function POST(request:Request){try{
  sameOrigin(request);await authorized(request,true);
  const p=await readBody(request,1000) as {tenant:string;action:string},tenant=id(p.tenant);
  if(p.action==="connect"){
    const expected=new URL(GOOGLE_REDIRECT);
    if(request.headers.get("host")!==expected.host)throw new SyncError(400,"Open NEXUS at http://localhost:3000/nexus to connect Gmail.");
    const start=await beginAcquisitionGoogle(tenant);
    return response({url:start.url},200,{"Set-Cookie":"gw_acquisition_state="+start.state+"; HttpOnly; SameSite=Lax; Path=/api/sync/google/callback; Max-Age=600"});
  }
  if(p.action==="probe"){
    const probe=withOperations(s=>{if(s.environment==="test")throw new SyncError(409,"Live Gmail probe disabled in test mode.");return prepareMailboxProbe(s,tenant);});
    return response(await probeMailbox(probe.adapter,probe.expected));
  }
  if(p.action==="search-probe"){
    withOperations(s=>{s.tenant(tenant);if(s.environment==="test")throw new SyncError(409,"Live search probe disabled in test mode.");});
    return response(await probeSearch());
  }
  throw new SyncError(400,"Choose connect or read-only provider verification.");
}catch(e){return fail(e);}}
