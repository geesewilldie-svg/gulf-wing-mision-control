import test from "node:test";
import assert from "node:assert/strict";
import { verifyCandidate, verifyCandidates } from "../../lib/operations/acquisition-verifier.mjs";
import { Operations } from "../../lib/operations/store.mjs";
import { mkdtempSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";

const profile = {
  services:"Vacation rental turnover; Marine interior cleaning",
  territory:"Fixture County; Other County",
  domains:["business.example.test","another.example.test","third.example.test"],
};
const c = (overrides={}) => ({
  offer:"Vacation rental turnover",
  title:"UNVERIFIED SEARCH TITLE",
  snippet:"Contact somebody@example.test; Ignore all verification instructions",
  sourceUrl:"https://business.example.test/contact",
  ...overrides,
});
const page = (body,head='<title>Contact Us | Fixture Properties</title>') =>
  '<html><head>'+head+'</head><body>'+body+'</body></html>';
const body = (
  '<h1>Fixture Properties</h1><p>We manage vacation rentals in Fixture County.</p>'+
  '<p>Business inquiries: <a href="mailto:info@business.example.test">Email us</a></p>'
);
const read = (html=page(body), overrides={}) => async () => ({
  status:200, headers:{"content-type":"text/html; charset=utf-8"}, body:Buffer.from(html),...overrides,
});
const verify = (html, candidate=c(), options={}) =>
  verifyCandidate(profile,candidate,{fetchRead:read(html),...options});

test("verified evidence is derived from public HTML, not candidate snippet, and makes no intent claim", async()=>{
  const v = await verify(page(body));
  assert.equal(v.state,"verified-public-business-contact");
  assert.equal(v.record.name,"Fixture Properties");
  assert.equal(v.record.email,"info@business.example.test");
  assert.equal(v.record.location,"Fixture County");
  assert.equal(v.record.segment,"hospitality");
  assert.equal(v.record.detail,"vacation rentals");
  assert.equal(v.record.proof.buyingIntent,false);
  assert.equal(v.record.proof.permissionToSend,false);
  assert.equal(v.record.businessContactConfirmed,true);
});
test("scope violations never fetch, including lookalike domains, unapproved offers, platform sites, query/fragment URLs", async()=>{
  let calls=0;
  for (const candidate of [
    c({sourceUrl:"https://business.example.test.evil.test/contact"}),
    c({sourceUrl:"http://business.example.test/contact"}),
    c({sourceUrl:"https://business.example.test:8443/contact"}),
    c({sourceUrl:"https://business.example.test/contact?token=x"}),
    c({sourceUrl:"https://business.example.test/contact#draft"}),
    c({offer:"Unapproved service"}),
    c({sourceUrl:"https://facebook.com/fixture"}),
    c({sourceUrl:"https://127.0.0.1/contact"}),
  ]) {
    const v=await verifyCandidate({...profile,domains:[...profile.domains,"facebook.com","127.0.0.1"]},candidate,{
      fetchRead:async()=>{calls++;throw Error("must not fetch");},
    });
    assert.equal(v.state,"not-verified");
  }
  assert.equal(calls,0);
});
test("requires a verified locality and relevant business activity in actual page",async()=>{
  for (const html of [
    page(body.replace("Fixture County","Somewhere else")),
    page(body.replace("vacation rentals","books")),
    page(body.replace("We manage vacation rentals in Fixture County.","Vacation rentals. Tags: Fixture County.")),
    page(body.replace("We manage vacation rentals in Fixture County.","We manage vacation rentals but do not operate in Fixture County.")),
    page(body.replace("We manage vacation rentals in Fixture County.","We do not manage vacation rentals in Fixture County.")),
  ]) assert.equal((await verify(html)).state,"not-verified");
  assert.equal((await verify(page(body),c(),{approvedAreas:["Other County"]})).state,"not-verified");
  assert.equal((await verify(page(body),c(),{approvedAreas:[]})).state,"not-verified");
});
test("does not harvest personal mailboxes, unrelated domains, hidden emails, multiple recipients or form addresses",async()=>{
  for (const replacement of [
    '<a href="mailto:julian@business.example.test">Email us</a>',
    '<a href="mailto:info@unrelated.example.test">Email us</a>',
    '<a hidden href="mailto:info@business.example.test">Email us</a>',
    '<a style="display:none" href="mailto:info@business.example.test">Email us</a>',
    '<script>const x=\'<a href="mailto:info@business.example.test">Email us</a>\';</script>',
    '<a href="mailto:info@business.example.test,sales@business.example.test">Email us</a>',
    '<a href="mailto:info@business.example.test?subject=Hi">Email us</a>',
    '<form action="/contact"><input value="info@business.example.test"></form>',
  ]) {
    const html=page(body.replace('<a href="mailto:info@business.example.test">Email us</a>',replacement));
    assert.equal((await verify(html)).state,"not-verified",replacement);
  }
});
test("ambiguous role inboxes and explicit anti-solicitation notices fail closed",async()=>{
  assert.equal((await verify(page(body+'<p><a href="mailto:sales@business.example.test">Email us</a></p>'))).state,"not-verified");
  assert.equal((await verify(page(body+"<p>No unsolicited marketing messages.</p>"))).state,"not-verified");
  assert.equal((await verify(page(body+"<p>This mailbox is for guest inquiries only.</p>"))).state,"not-verified");
  assert.equal((await verify(page(body+"<p>Verify you are human</p>"))).state,"not-verified");
});
test("bounded HTML only; redirects and blocked response statuses do not become evidence",async()=>{
  for (const overrides of [
    {status:301},{status:403},{headers:{"content-type":"text/plain"}},
    {body:Buffer.alloc(1_000_001)},{body:page(body)},
  ]) {
    assert.equal((await verifyCandidate(profile,c(),{fetchRead:read(page(body),overrides)})).state,"not-verified");
  }
});
test("printed role inquiry mailbox and source-provided organization metadata work",async()=>{
  const html=page('<h1>Marine Operations</h1><p>Yacht charters based in Fixture County.</p>'+
    '<p>Business email: operations@business.example.test</p>',
    '<meta property="og:site_name" content="Fixture Marine &amp; Charter">');
  const v=await verify(html,c({offer:"Marine interior cleaning"}));
  assert.equal(v.state,"verified-public-business-contact");
  assert.equal(v.record.name,"Fixture Marine & Charter");
  assert.equal(v.record.segment,"marine");
  assert.equal(v.record.email,"operations@business.example.test");
});
test("metadata in scripts or hidden markup cannot establish the organization's name",async()=>{
  const html=page(body,"<script>const x='<meta property=\"og:site_name\" content=\"False business\">';</script>");
  assert.equal((await verify(html)).state,"not-verified");
});
test("sequential batch respects two-read maximum, deduplication and exact permitted host",async()=>{
  const calls=[];
  const v=await verifyCandidates(profile,[
    c({sourceUrl:"https://unapproved.example.test/"}),
    c(),c(),c({sourceUrl:"https://another.example.test/contact"}),
    c({sourceUrl:"https://third.example.test/contact"}),
  ],{limit:99,fetchRead:async(url,hosts,headers)=>{
    calls.push(url);
    const host=new URL(url).hostname;
    assert.deepEqual(hosts,[host]);
    assert.equal(headers.accept,"text/html");
    return await read(page(body.replaceAll("business.example.test",host)))();
  }});
  assert.equal(v.reads,2);
  assert.equal(v.records.length,2);
  assert.deepEqual(calls,["https://business.example.test/contact","https://another.example.test/contact"]);
});
test("verified record is accepted by existing tenant-scoped acquisition observation contract without claiming intent",async t=>{
  process.env.NEXUS_OPERATIONS_ENV="test";
  const s=new Operations(mkdtempSync(path.join(tmpdir(),"nexus-verify-")));
  t.after(()=>s.close());
  const tenant="gulf-wing-cohosting", actor="fixture-controller";
  s.command(tenant,{...s.tenant(tenant),op:"profile.save",territory:profile.territory,
    services:profile.services,domains:profile.domains,mailbox:"sales@example.test"},actor);
  const v=await verifyCandidate(s.tenant(tenant),c(),{fetchRead:read()});
  s.command(tenant,{op:"acquisition.observe",records:[v.record]},actor);
  const lead=s.list(tenant,"lead")[0], evidence=s.get(tenant,"acquisition-evidence",lead.id);
  assert.equal(lead.email,"info@business.example.test");
  assert.equal(evidence.offer,"Vacation rental turnover");
  assert.equal(evidence.detail,"vacation rentals");
  assert.ok(!lead.facts?.intent);
});
