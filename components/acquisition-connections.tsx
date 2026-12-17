"use client";
import { useEffect,useState } from "react";
type State={environment:string;mailboxConfigured:boolean;gmailCredential:boolean;credentialRef:string;dispatchEnabled:boolean;searchConfigured:boolean;campaignEnabled:boolean;oauthClientConfigured:boolean;budget:number};
export default function AcquisitionConnections({tenant}:{tenant:string}){
  const [data,setData]=useState<State|null>(null),[result,setResult]=useState(""),[busy,setBusy]=useState(false);
  const url="/api/sync/operations/acquisition-connection";
  useEffect(()=>{
    const abort=new AbortController();setData(null);setResult("");
    fetch(url+"?tenant="+encodeURIComponent(tenant),{signal:abort.signal,cache:"no-store"}).then(async r=>{
      if(!r.ok)throw Error();const next=await r.json();if(!abort.signal.aborted)setData(next);
    }).catch(()=>{if(!abort.signal.aborted)setResult("Connection status unavailable.")});return()=>abort.abort();
  },[tenant]);
  async function action(action:string){
    setBusy(true);setResult("");try{
      const r=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({tenant,action})});
      const v=await r.json();if(!r.ok)throw Error(v.error||"Connection test unavailable.");
      if(action==="connect"){
        const target=new URL(v.url);if(target.origin!=="https://accounts.google.com")throw Error("Unexpected sign-in destination.");
        window.location.assign(target.toString());return;
      }
      setResult(action==="probe"?"Mailbox verification: "+v.gmail+". Messages sent: 0.":"Local search verification: "+v.search+".");
    }catch(e){setResult(e instanceof Error?e.message:"Connection unavailable.");}finally{setBusy(false)}
  }
  return <section aria-label="Client acquisition connections" className="nexus-card">
    <h3>Client acquisition connections</h3>
    {data?<><p>Gmail: {data.gmailCredential?"Credential stored; verify mailbox":"Not connected"}. Local search: {data.searchConfigured?"Configured; verify connectivity":"Not configured"}.</p>
      <p>Environment: {data.environment}. Campaign: {data.campaignEnabled?"Enabled":"Inactive"}. Live dispatch gate: {data.dispatchEnabled?"Enabled":"Off"}. Added software budget: $0.</p>
      <p>Connecting Gmail requests read and send access for the configured company mailbox. It does not authorize a campaign or send mail. Google may require consent and account setup.</p>
      <div className="nexus-actions">
        <button disabled={busy||data.environment==="test"||!data.oauthClientConfigured||!data.mailboxConfigured||data.campaignEnabled} onClick={()=>void action("connect")}>Connect company Gmail</button>
        <button disabled={busy||data.environment==="test"||!data.gmailCredential} onClick={()=>void action("probe")}>Verify mailbox (no send)</button>
        <button disabled={busy||data.environment==="test"||!data.searchConfigured} onClick={()=>void action("search-probe")}>Verify local search</button>
      </div>
      {!data.mailboxConfigured&&<p>Save the company business email in Settings before connecting Gmail.</p>}
      {data.gmailCredential&&<p>Campaign credential reference: {data.credentialRef}</p>}
    </>:!result&&<p role="status">Checking local configuration.</p>}
    {result&&<p role="status">{result}</p>}
  </section>;
}
