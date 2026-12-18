import os from "node:os";
import { X509Certificate,createPrivateKey } from "node:crypto";
import { inspectPinnedServerCertificate } from "./private-worker-client.mjs";
import { isPrivateGridAddress } from "./private-grid-protocol.mjs";

// Offline coordinator readiness; no socket binding, scanning, network
// changes, secret disclosure, node enrollment or production operations.
export function inspectCoordinatorReadiness({host,cert,key,status,confirmedLocalCheck,interfaces=os.networkInterfaces}){
  if(confirmedLocalCheck!==true||!isPrivateGridAddress(host))throw Error("Explicit private-IP local check required");
  const assigned=host==="127.0.0.1"||Object.values(interfaces()).flat().some(e=>e?.family==="IPv4"&&e.address===host&&!e.internal);
  let certificate=null,keyMatches=false;
  try{certificate=inspectPinnedServerCertificate(host,cert);}catch{/* Failed readiness, not an attempt to connect. */}
  try{if(certificate)keyMatches=new X509Certificate(cert).checkPrivateKey(createPrivateKey(key));}catch{/* Invalid or mismatched key. */}
  const coordinatorOptedIn=status?.enabled===true&&status?.stateAvailable===true&&status?.syntheticJobsEnabled===true;
  return {assignedPrivateInterface:assigned,loopbackOnly:host==="127.0.0.1",certificateValid:certificate!==null,keyMatches,
    fingerprint256:certificate?.fingerprint256??null,validUntil:certificate?.validUntil??null,coordinatorOptedIn,
    readyForExplicitBind:assigned&&certificate!==null&&keyMatches&&coordinatorOptedIn,
    readyForAttemptedPrivateDeviceConnection:host!=="127.0.0.1"&&assigned&&certificate!==null&&keyMatches&&coordinatorOptedIn,
    listenerStarted:false,remoteConnectivityVerified:false,additionalProviderCostUSD:0};
}
