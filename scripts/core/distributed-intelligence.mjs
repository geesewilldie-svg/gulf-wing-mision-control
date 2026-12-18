import { Operations } from "../../lib/operations/store.mjs";
import { intelligenceManager } from "../../lib/core/distributed-intelligence.mjs";

const [command,...args]=process.argv.slice(2);
const usage="Usage: npm run core:intelligence -- status | catalog --confirm-public | smoke aperture|qwen --confirm-public";
const base={confirmedPublic:true,purpose:"synthetic-test",audience:"adult"};
let store;
try{
  if(!["test","staging"].includes(process.env.NEXUS_OPERATIONS_ENV))throw Error("Set NEXUS_OPERATIONS_ENV=test or staging explicitly");
  if(command==="status"&&args.length===0){
    store=new Operations();console.log(JSON.stringify(intelligenceManager(store).status(),null,2));
  }else if(command==="catalog"&&args.length===1&&args[0]==="--confirm-public"){
    store=new Operations();console.log(JSON.stringify(await intelligenceManager(store).discover(base),null,2));
  }else if(command==="smoke"&&args.length===2&&["aperture","qwen"].includes(args[0])&&args[1]==="--confirm-public"){
    store=new Operations();const result=await intelligenceManager(store).smoke({...base,test:args[0]});
    console.log(JSON.stringify(result,null,2));if(result.status!=="pass")process.exitCode=2;
  }else{console.error(usage);process.exitCode=1;}
}catch(e){console.error(e.message);process.exitCode=1;}
finally{store?.close();}
