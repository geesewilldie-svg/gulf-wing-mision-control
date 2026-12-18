import { createServer } from "node:https";
import { LIMIT,TOKEN,paths,isPrivateGridAddress,boundedJSON } from "./private-grid-protocol.mjs";
export {isPrivateGridAddress} from "./private-grid-protocol.mjs";
export {createPrivateWorkerClient,executeFixedSynthetic,runPrivateWorkerOnce,executeToyPipelineStage,runToyPipelineWorkerOnce} from "./private-worker-client.mjs";

// Encrypted listener: loopback by default. Explicit private-interface binding
// is a separate operator action; never bind wildcard or public interfaces.
export function createPrivateWorkerServer(manager,{key,cert}){
  const server=createServer({key,cert,minVersion:"TLSv1.2",requestTimeout:5000,headersTimeout:5000,
    handshakeTimeout:5000,maxHeaderSize:8192},async(req,res)=>{
    const send=(code,data)=>{
      if(res.destroyed)return;
      res.writeHead(code,{"Content-Type":"application/json","Cache-Control":"no-store","Connection":"close"});
      res.end(JSON.stringify(data));
    };
    const route=Object.keys(paths).find(k=>paths[k]===req.url);
    if(req.method!=="POST"||!route){send(404,{error:"Not found"});return;}
    const auth=req.headers.authorization;
    if(typeof auth!=="string"||!auth.startsWith("Bearer ")||!TOKEN.test(auth.slice(7))){send(401,{error:"Node authorization denied"});return;}
    if(req.headers["content-type"]!=="application/json"||!/^\d+$/.test(req.headers["content-length"]??"")||
      Number(req.headers["content-length"])>LIMIT){send(400,{error:"Invalid request"});return;}
    try{
      const body=await boundedJSON(req),token=auth.slice(7);
      const result=route==="heartbeat"?manager.heartbeat(token,body):route==="claim"?manager.claimSynthetic(token,body):
        route==="finish"?manager.finishSynthetic(token,body):route==="claimStage"?manager.claimToyStage(token,body):manager.finishToyStage(token,body);
      send(200,result);
    }catch{if(!res.headersSent)send(403,{error:"Request rejected"});}
  });
  server.maxConnections=16;server.setTimeout(8000,socket=>socket.destroy());
  return Object.freeze({
    async listen({host="127.0.0.1",port=0,confirmedPrivateBind=false}={}){
      if(!isPrivateGridAddress(host)||!Number.isInteger(port)||port<0||port>65535||
         (host!=="127.0.0.1"&&confirmedPrivateBind!==true))throw Error("Explicit private-interface bind required");
      await new Promise((resolve,reject)=>{
        const fail=e=>reject(e);server.once("error",fail);
        server.listen(port,host,()=>{server.off("error",fail);resolve();});
      });
      return server.address().port;
    },
    address:()=>server.address(),
    close:()=>new Promise(resolve=>server.close(()=>resolve())),
  });
}
