import {runFeatures} from "./feature-engine.mjs";
import {validateDerived} from "./derived-validator.mjs";
import {runTheoryIntegration} from "./theory-integration.mjs";
import {theoryRequests,theoryOptions} from "./theory-ui-helpers.mjs";
import {createStrategyExport} from "./strategy-export.mjs?v=0391";
import {analyzeContexts} from "./multi-context.mjs?v=0391";
async function analyzeOne(data){
 try{
  const {packet,observationSchema,requests,theory}=data,settings={...data.settings};
  const bytes=new TextEncoder().encode(JSON.stringify(packet));
  const hash=await crypto.subtle.digest("SHA-256",bytes);
  settings.input_packet_ref="sha256:"+Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,"0")).join("");
  const response=await fetch("derived-feature.schema.json");
  if(!response.ok)throw Error("派生Schema取得失敗");
  const schema=await response.json(),run=runFeatures(packet,observationSchema,settings,requests);
  if(!run.ok){return {ok:false,errors:run.errors}}
  for(const r of run.results){const v=validateDerived(r,schema);if(!v.ok)throw Error(r.result_id+" 派生結果検査失敗: "+JSON.stringify(v.errors.slice(0,3)))}
  let theory_integration=null;
  if(theory?.enabled){
   try{
    const obs=packet.observations.find(o=>o.id===settings.observation_id);
    const options=theoryOptions(obs.kind,theory.options_text??"");
    const [tr,dr]=await Promise.all([fetch("theory-result.schema.json"),fetch("theory-definitions.json")]);
    if(!tr.ok||!dr.ok)throw Error("理論定義・Schema取得失敗");
    const [theorySchema,definitions]=await Promise.all([tr.json(),dr.json()]);
    const plans=[{run_id:"selected",settings:{...settings,...options},requests:theoryRequests(obs.kind)}],requirements=[];
    const integration=runTheoryIntegration(packet,{observation:observationSchema,derived:schema,theory:theorySchema},definitions,plans,requirements);
    theory_integration={...integration,plans,requirements,definitions_version:definitions.version};
   }catch(e){theory_integration={ok:false,errors:[{message:e.message}],runs:[],report:null}}
  }
  const result={ok:true,results:run.results,warnings:run.warnings,settings,requests,input_packet_ref:settings.input_packet_ref,theory_integration};
  try{result.strategy_export=createStrategyExport(packet,result)}catch(e){result.strategy_export_error=e.message}
  return result;
 }catch(e){return {ok:false,errors:[{message:e.message}]}}
}
async function analyzeMessage(data,progress){return analyzeContexts(data,analyzeOne,progress)}
if(typeof self!=="undefined")self.onmessage=async e=>self.postMessage(await analyzeMessage(e.data,p=>self.postMessage({progress:p})));
export {analyzeMessage};
