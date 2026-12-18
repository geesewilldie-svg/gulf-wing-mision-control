import { createServer } from "node:http";

const MAX_BODY=16384;
const TOKEN=/^[0-9a-f-]{36}\.[0-9a-f]{64}$/;
async function readJSON(stream,limit){
  let size=0;const chunks=[];
  for await(const chunk of stream){
    size+=chunk.length??chunk.byteLength;
    if(size>limit)throw Error("Body too large");
    chunks.push(Buffer.from(chunk));
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
// The lab listener has no remote bind option and no public tunnel. It only
// accepts the authenticated heartbeat, not jobs or administrative requests.
export function createHeartbeatLab(manager){
  const server=createServer({requestTimeout:5000,headersTimeout:5000,maxHeaderSize:8192},async(req,res)=>{
    const send=(status,body)=>{
      res.writeHead(status,{"Content-Type":"application/json","Cache-Control":"no-store","Connection":"close"});
      res.end(JSON.stringify(body));
    };
    if(req.method!=="POST"||req.url!=="/v1/nodes/heartbeat"){send(404,{error:"Not found"});return;}
    const auth=typeof req.headers.authorization==="string"?req.headers.authorization:"";
    if(!auth.startsWith("Bearer ")||!TOKEN.test(auth.slice(7))){send(401,{error:"Node authorization denied"});return;}
    if(req.headers["content-type"]!=="application/json"||
       !/^[0-9]+$/.test(req.headers["content-length"]??"")||
       Number(req.headers["content-length"])>MAX_BODY){send(400,{error:"Invalid report"});return;}
    try{const report=await readJSON(req,MAX_BODY);send(200,manager.heartbeat(auth.slice(7),report));}
    catch{if(!res.headersSent)send(403,{error:"Report rejected"});}
  });
  server.maxConnections=16;
  return Object.freeze({
    async listen(port=0){
      if(!Number.isInteger(port)||port<0||port>65535)throw Error("Invalid loopback port");
      await new Promise((resolve,reject)=>{
        const fail=e=>reject(e);
        server.once("error",fail);
        server.listen(port,"127.0.0.1",()=>{server.off("error",fail);resolve();});
      });
      return server.address().port;
    },
    close:()=>new Promise(resolve=>server.close(()=>resolve())),
    address:()=>server.address(),
  });
}
export { discoverLocalCapacity } from "./local-capacity.mjs";
export async function reportToLab({port,token,report,confirmedOwnerConsent},transport=fetch){
  if(confirmedOwnerConsent!==true||!TOKEN.test(token??"")||!Number.isInteger(port)||port<1||port>65535)
    throw Error("Owner confirmation, valid token and local port required");
  const body=JSON.stringify(report);
  if(Buffer.byteLength(body)>MAX_BODY)throw Error("Invalid report");
  const res=await transport("http://127.0.0.1:"+port+"/v1/nodes/heartbeat",{
    method:"POST",redirect:"error",signal:AbortSignal.timeout(5000),
    headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body,
  });
  if(!res.ok)throw Error("Local heartbeat rejected");
  const result=await readJSON(res.body,4096);
  if(result?.accepted!==true)throw Error("Invalid heartbeat response");
  return {accepted:true,expiresInMs:result.expiresInMs};
}
