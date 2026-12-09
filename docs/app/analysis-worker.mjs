import {runFeatures} from "./feature-engine.mjs";
import {validateDerived} from "./derived-validator.mjs";
self.onmessage=async e=>{
 try{
  const {packet,observationSchema,settings,requests}=e.data;
  const bytes=new TextEncoder().encode(JSON.stringify(packet));
  const hash=await crypto.subtle.digest("SHA-256",bytes);
  settings.input_packet_ref="sha256:"+Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,"0")).join("");
  const response=await fetch("derived-feature.schema.json");
  if(!response.ok)throw Error("派生Schema取得失敗");
  const schema=await response.json(),run=runFeatures(packet,observationSchema,settings,requests);
  if(!run.ok){self.postMessage({ok:false,errors:run.errors});return}
  for(const r of run.results){const v=validateDerived(r,schema);if(!v.ok)throw Error(r.result_id+" 派生結果検査失敗: "+JSON.stringify(v.errors.slice(0,3)))}
  self.postMessage({ok:true,results:run.results,warnings:run.warnings,settings,requests,input_packet_ref:settings.input_packet_ref});
 }catch(e){self.postMessage({ok:false,errors:[{message:e.message}]})}
};
