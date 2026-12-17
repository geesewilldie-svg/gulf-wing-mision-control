import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Operations } from "../../lib/operations/store.mjs";
import { GMAIL_REF,GMAIL_SCOPES,gmailOAuthStart,checkOAuthState,exchangeGmail,storeGmailConnection,acquisitionConnectionState,probeMailbox,probeSearch } from "../../lib/operations/acquisition-connection.mjs";
import { readSecret } from "../../lib/operations/vault.mjs";
const tenant="gulf-wing-cohosting",redirect="http://localhost:3000/api/sync/google/callback",client={clientId:"fixture-client",clientSecret:"fixture-secret"};
process.env.NEXUS_OPERATIONS_ENV="test";
function setup(t){const s=new Operations(mkdtempSync(path.join(tmpdir(),"nexus-connect-")));t.after(()=>s.close());s.command(tenant,{...s.tenant(tenant),op:"profile.save",mailbox:"sales@example.test"},"fixture");return s;}
function fake(scopes=GMAIL_SCOPES,email="sales@example.test"){
  const calls=[];return {calls,request:async(url,init)=>{calls.push({url,init});
    if(url.includes("oauth2.googleapis.com/token"))return Response.json({scope:scopes.join(" "),access_token:"mock-access",refresh_token:"mock-refresh"});
    if(url.includes("userinfo"))return Response.json({email,email_verified:true});
    if(url.endsWith("/profile"))return Response.json({emailAddress:email});
    throw Error("Unapproved request");}};
}
test("separate OAuth requests only Gmail and identity scopes, PKCE and one-time state",t=>{
  const s=setup(t),start=gmailOAuthStart(s.tenant(tenant),client,redirect),u=new URL(start.url),p=start.pending;
  assert.equal(u.origin,"https://accounts.google.com");assert.deepEqual(u.searchParams.get("scope").split(" "),["openid","email",...GMAIL_SCOPES]);
  assert.equal(u.searchParams.get("code_challenge_method"),"S256");assert.equal(u.searchParams.get("redirect_uri"),redirect);
  assert.ok(!start.url.includes(client.clientSecret));assert.doesNotThrow(()=>checkOAuthState(p,p.state,p.state,"code"));
  assert.throws(()=>checkOAuthState(p,p.state,"invalid","code"),/verified/);assert.throws(()=>checkOAuthState(p,p.state,p.state,"code",p.expires+1),/verified/);
});
test("scope and mailbox identity verification; encrypted tenant-local credential; no enabling or sending",async t=>{
  const s=setup(t),p=gmailOAuthStart(s.tenant(tenant),client,redirect).pending,f=fake();
  const creds=await exchangeGmail(p,"fake-code",client,redirect,f.request);
  assert.equal(f.calls.length,3);assert.ok(f.calls.every(x=>!x.url.includes("messages/send")));
  assert.equal(f.calls[0].init.body.get("code_verifier"),p.verifier);
  storeGmailConnection(s,p,creds);assert.equal(JSON.parse(readSecret(s,tenant,GMAIL_REF)).refreshToken,"mock-refresh");
  assert.doesNotMatch(JSON.stringify(s.snapshot(tenant)),/mock-refresh|fixture-secret/);
  const state=acquisitionConnectionState(s,tenant,{NEXUS_ACQUISITION_LIVE:"enabled"});assert.equal(state.gmailCredential,true);assert.equal(state.dispatchEnabled,false);assert.equal(state.campaignEnabled,false);
  await assert.rejects(exchangeGmail(p,"code",client,redirect,fake([GMAIL_SCOPES[0]]).request),/verified/);
  await assert.rejects(exchangeGmail(p,"code",client,redirect,fake(GMAIL_SCOPES,"other@example.test").request),/verified/);
  s.command(tenant,{...s.tenant(tenant),op:"profile.save",mailbox:"different@example.test"},"fixture");
  assert.throws(()=>storeGmailConnection(s,p,creds),/verified/);
});
test("provider probes are read-only, bounded, and disclose no client records or secrets",async()=>{
  assert.deepEqual(await probeMailbox({profile:async()=>"sales@example.test"},"sales@example.test"),{gmail:"verified",sent:0});
  assert.equal((await probeMailbox({profile:async()=>"other@example.test"},"sales@example.test")).gmail,"sender-mismatch");
  assert.equal((await probeMailbox({profile:async()=>{throw Error()}},"sales@example.test")).gmail,"unavailable");
  assert.equal((await probeSearch({})).search,"configuration-required");
  const env={NEXUS_ACQUISITION_SEARCH:"enabled",GW_NEXUS_SEARXNG_PORT:"8888"};
  const result=await probeSearch(env,async(url,init)=>{assert.equal(url,"http://127.0.0.1:8888/search?q=SearXNG&format=json");assert.equal(init.redirect,"error");return Response.json({results:[]});});
  assert.equal(result.search,"verified");assert.equal((await probeSearch(env,async()=>new Response("bad",{status:403}))).search,"unavailable");
});
