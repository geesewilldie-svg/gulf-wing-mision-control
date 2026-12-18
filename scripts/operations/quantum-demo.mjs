// Local, non-persistent demonstration; no API calls or model downloads.
import { evaluateQuantum } from "../../lib/operations/quantum-intelligence.mjs";
const demo={objective:"crew-scheduling",target:70,resourceLimit:4,riskAversion:0.4,candidates:[
  {key:"stable",costUsd:0,resources:2,scenarios:[{probability:0.5,score:72},{probability:0.5,score:84}]},
  {key:"volatile",costUsd:0,resources:3,scenarios:[{probability:0.5,score:40},{probability:0.5,score:100}]},
  {key:"paid",costUsd:1,resources:1,scenarios:[{probability:1,score:100}]}
]};
console.log(JSON.stringify(evaluateQuantum(demo),null,2));
