import { OpsError, id, text } from "./csv.mjs";
import { evaluateQuantum } from "./quantum-intelligence.mjs";

export const quantumProposalLimits=Object.freeze({retained:50,ttlMs:24*60*60*1000});
const fail=(status,message)=>{throw new OpsError(status,message);};
const only=(p,fields,status=400)=>{
  if(!p||typeof p!=="object"||Array.isArray(p)||Object.keys(p).some(k=>!fields.includes(k)))
    fail(status,"Unsupported Quantum Intelligence proposal fields.");
};
const bounded=(v,min,max,name)=>{
  if(typeof v!=="number"||!Number.isFinite(v)||v<min||v>max)
    fail(400,name+" must be between "+min+" and "+max+".");
  return v;
};
export function validateQuantumProposal(p) {
  only(p,["op","tenant","objective","goal","scoreMeasure","resourceUnit","target","resourceLimit","riskAversion"]);
  if(p.op!=="quantum.propose") fail(400,"Choose a local strategy proposal command.");
  return {objective:id(p.objective),goal:text(p.goal,600),scoreMeasure:text(p.scoreMeasure,120),
    resourceUnit:text(p.resourceUnit,80),target:bounded(p.target,0,100,"Target score"),
    resourceLimit:bounded(p.resourceLimit,0,1e6,"Resource limit"),riskAversion:bounded(p.riskAversion,0,1,"Risk aversion")};
}
// Strictly bounded data only, never a command, URL, tool invocation, or executable output.
// Model estimates are not facts and only the deterministic evaluator decides eligibility.
export function parseQuantumProposal(raw, request) {
  if(typeof raw!=="string"||!raw.trim()||raw.length>12000)
    fail(422,"Local AI did not return a complete bounded strategy draft.");
  let parsed;
  try {
    const body=raw.trim();
    const fenced=body.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
    parsed=JSON.parse(fenced?fenced[1]:body);
    only(parsed,["candidates"],422);
    if(!Array.isArray(parsed.candidates)||parsed.candidates.length<2||parsed.candidates.length>4)
      fail(422,"Local AI must propose two to four strategies.");
    const notes=[];
    const candidates=parsed.candidates.map(c=>{
      only(c,["key","costUsd","resources","scenarios","summary"],422);
      if(!Array.isArray(c.scenarios)||c.scenarios.length<1||c.scenarios.length>3)
        fail(422,"Each local AI strategy needs one to three outcomes.");
      const key=id(c.key);
      notes.push({key,summary:text(c.summary,180)});
      return {key,costUsd:c.costUsd,resources:c.resources,scenarios:c.scenarios};
    });
    const input={objective:request.objective,target:request.target,resourceLimit:request.resourceLimit,
      riskAversion:request.riskAversion,candidates};
    evaluateQuantum(input); // enforces exact schema, unique keys, normalized probabilities, numeric bounds.
    return {input,notes};
  } catch(error){
    if(error instanceof OpsError&&error.status===422)throw error;
    fail(422,"Local AI returned malformed or invalid strategy assumptions. No draft was saved; enter strategies manually or try again.");
  }
}
