import {validateDerived} from "./derived-validator.mjs";
import {fromRationalValue,compare,add,rational,sub,div,parseDecimal,rationalValue} from "./arithmetic.mjs";
import {and3,applicability} from "./theory-engine.mjs";
import {rangeEvidence,bollingerExact} from "./technical-theories.mjs";
import {statisticsReport,ar1Gate} from "./statistical-theories.mjs";
import {stochasticReport} from "./stochastic-theories.mjs";
import {microstructureReport} from "./microstructure-theories.mjs";
function validateTheoryResult(r,schema,definitions,packet,featureResults,settings){
 const shape=validateDerived(r,schema);if(!shape.ok)return shape;
 const errors=[],err=(path,message)=>errors.push({path,message}),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),uniq=a=>new Set(a).size===a.length;
 const s=definitions.specifications.find(x=>x.knowledge_id===r.knowledge_id&&x.variant===r.variant);
 if(!s||s.definition_version!==r.definition_version)return {ok:false,errors:[{path:"/knowledge_id",message:"UNKNOWN_DEFINITION"}]};
 const obs=packet.observations.find(o=>o.id===settings.observation_id),fs=new Map(featureResults.map(f=>[f.result_id,f]));
 const microIds=["T-0006","T-0016","T-0017","T-0007","T-0031"],hasMicro=microIds.includes(r.knowledge_id)&&r.settings.microstructure_evidence!=null;
 const expectedObs=hasMicro?(r.settings.microstructure_evidence.evidence?.observation_ids??[obs?.id]):[obs?.id];
 if(!obs||r.result_id!=="theory:"+s.knowledge_id+":"+s.variant||r.input_packet_ref!==settings.input_packet_ref||r.instrument_id!==obs.instrument_id||r.dataset_kind!==packet.dataset_kind||r.mode!==(settings.mode??"exploratory")||r.analysis_as_of!==(settings.analysis_as_of===undefined?packet.analysis_as_of:settings.analysis_as_of)||!eq(r.source_observation_ids,expectedObs))err("","CONTEXT_MISMATCH");
 if(!uniq(r.feature_result_ids)||!uniq(featureResults.map(f=>f.result_id)))err("/feature_result_ids","DUPLICATE_FEATURE");
 for(const k of r.feature_result_ids){const f=fs.get(k);if(!f||f.input_packet_ref!==r.input_packet_ref||f.instrument_id!==r.instrument_id||!eq(f.source_observation_ids,[obs?.id])||f.analysis_as_of!==r.analysis_as_of||f.dataset_kind!==r.dataset_kind||!eq(f.parameters,r.settings.bound_feature_parameters?.[k]))err("/feature_result_ids","FEATURE_CONTEXT_MISMATCH")}
 const validRef=k=>r.source_observation_ids.includes(k)||r.feature_result_ids.includes(k);
 if(!uniq(r.checks.map(c=>c.check_id)))err("/checks","DUPLICATE_CHECK");
 for(const c of r.checks){if(definitions.predicate_contracts[c.predicate]?.axis!==c.axis)err("/checks","PREDICATE_AXIS_MISMATCH");if(!uniq(c.evidence_refs)||c.evidence_refs.some(k=>!validRef(k)))err("/checks","UNRESOLVED_EVIDENCE")}
 for(const p of new Set([...s.common_predicates,...s.conditions.map(c=>c.predicate)]))if(!r.checks.some(c=>c.predicate===p))err("/checks","MISSING_PREDICATE:"+p);
 const data=and3(r.checks.filter(c=>c.axis==="data").map(c=>c.state)),ms=r.checks.filter(c=>c.axis==="model"),model=ms.length?and3(ms.map(c=>c.state)):s.claim_kind==="model"?"unknown":"not_applicable";
 if(r.data_status!==data||r.model_status!==model||r.applicability!==applicability(data,model))err("/applicability","AGGREGATION_MISMATCH");
 if(r.predictive_validation!==(s.claim_kind==="descriptive"?"not_applicable":"not_evaluated")||r.strategy_validation!=="not_evaluated")err("/predictive_validation","UNSUPPORTED_VALIDATION_CLAIM");
 if(!uniq(r.conclusions.map(c=>c.output_id))||r.conclusions.length!==s.outputs.length)err("/conclusions","OUTPUT_SET_MISMATCH");
 for(const c of r.conclusions){
  const o=s.outputs.find(x=>x.name===c.output_id);if(!o){err("/conclusions","UNKNOWN_OUTPUT");continue}
  if(c.claim_kind!==(s.claim_kind==="model"?"conditional_model":s.claim_kind))err("/conclusions","CLAIM_KIND_MISMATCH");
  if(c.evidence_refs.some(k=>!validRef(k))||!uniq(c.evidence_refs))err("/conclusions","UNRESOLVED_EVIDENCE");
  if(c.quality==="defined"){
   if(r.applicability!=="candidate"||!c.evidence_refs.length||!c.unit)err("/conclusions","UNSUPPORTED_OUTPUT");
   if(o.kind==="scalar"){try{if(r.knowledge_id==="T-0009"&&["reversion_rate","half_life"].includes(c.output_id)){const method=c.output_id==="reversion_rate"?"binary64_ou_kappa_per_second":"binary64_ou_half_life_seconds";if(c.value?.kind!=="approximate"||c.value.method!==method||c.value.error_bound!==null||!Number.isFinite(c.value.number)||c.value.number<=0)throw Error()}else if(c.output_id==="realized_volatility"&&r.knowledge_id==="T-0011"){if(c.value?.kind!=="approximate"||c.value.method!=="binary64_realized_volatility"||c.value.error_bound!==null||!Number.isFinite(c.value.number)||c.value.number<0)throw Error()}else fromRationalValue(c.value)}catch{err("/conclusions","INVALID_NUMERIC_VALUE")}}
   else if(o.kind==="category"){if(typeof c.value!=="string"||!c.value)err("/conclusions","INVALID_CATEGORY")}
   else if(r.knowledge_id==="T-0045"&&o.kind==="distribution"){
    try{const v=c.value;if(v.kind!=="volume_distribution"||!Array.isArray(v.bins)||!v.bins.length)throw Error();const total=fromRationalValue(v.total_quantity);let q=rational(0n),m=rational(0n),prev=null;for(const b of v.bins){const l=fromRationalValue(b.lower),u=fromRationalValue(b.upper),x=fromRationalValue(b.quantity),y=fromRationalValue(b.mass);if(compare(l,u)>=0||prev&&compare(prev,l)>0||x.n<=0n||compare(y,div(x,total))!==0)throw Error();prev=u;q=add(q,x);m=add(m,y)}if(compare(q,total)!==0||compare(m,rational(1n))!==0)throw Error()}catch{err("/conclusions","INVALID_DISTRIBUTION")}
   }else if(r.knowledge_id==="T-0045"&&o.kind==="set"){
    try{const bins=r.conclusions.find(x=>x.output_id==="volume_profile").value.bins;let max=rational(0n);for(const b of bins){const q=fromRationalValue(b.quantity);if(compare(q,max)>0)max=q}const expected=bins.filter(b=>compare(fromRationalValue(b.quantity),max)===0).map(b=>({lower:b.lower,upper:b.upper}));if(!eq(expected,c.value))throw Error()}catch{err("/conclusions","INVALID_MODAL_SET")}
   }else if(r.knowledge_id==="T-0013"&&["report","series"].includes(o.kind)){if(!c.value||typeof c.value!=="object"||Array.isArray(c.value))err("/conclusions","INVALID_AR1_OUTPUT")}
   else err("/conclusions","UNSUPPORTED_OUTPUT_KIND");
   const ins=packet.instruments.find(i=>i.id===r.instrument_id),price=ins?.currency+"/"+ins?.quantity_unit,unit=o.unit==="price"?price:o.unit==="price/bar"?price+"/bar":o.unit;
   if(c.unit!==unit)err("/conclusions","UNIT_MISMATCH");
   if(c.scope!==(["T-0013","T-0009","A-0001"].includes(r.knowledge_id)?"conditional_model":obs?.kind==="order_book"?"snapshot":r.settings.series_scope))err("/conclusions","SCOPE_MISMATCH");
  }else if(c.value!==null)err("/conclusions","UNDEFINED_NON_NULL");
 }
 if(hasMicro){
  try{
   const cfg={...settings,mode:r.mode,analysis_as_of:r.analysis_as_of,series_scope:settings.series_scope??"covered_market_interval"};
   const e=microstructureReport(r.knowledge_id,packet,obs,cfg);
   if(!eq(e,r.settings.microstructure_evidence)||!eq(r.source_observation_ids,e.evidence?.observation_ids??[obs.id]))throw Error();
   if(r.applicability==="candidate"){
    if(r.knowledge_id!=="T-0006")throw Error();
    const v=k=>r.conclusions.find(c=>c.output_id===k)?.value;
    for(const k of ["weighted_midpoint","best_imbalance","weighted_displacement"])if(!eq(v(k),e.state==="pass"?e.evidence.snapshot[k]:null))throw Error();
    if(e.state==="pass"&&(!eq(v("spread"),e.evidence.snapshot.spread)||!eq(v("midpoint"),e.evidence.snapshot.midpoint)))throw Error();
   }
  }catch{err("/settings/microstructure_evidence","MICROSTRUCTURE_EVIDENCE_MISMATCH")}
 }else if(r.applicability==="candidate"&&microIds.includes(r.knowledge_id))err("/settings/microstructure_evidence","MICROSTRUCTURE_EVIDENCE_REQUIRED");
 if(["T-0009","T-0012","T-0022","A-0001"].includes(r.knowledge_id)&&r.settings.stochastic_evidence!=null){
  try{
   const bs=fs.get("result:bar.ohlcv")?.value?.aggregation?.bars??[],tau=Date.parse(r.analysis_as_of),ended=bs.filter(b=>b.elapsed==="ended"&&Date.parse(b.end)<=tau),target=settings.target_end===undefined?ended.at(-1):ended.find(b=>Date.parse(b.end)===Date.parse(settings.target_end));
   if((target?.start??null)!==r.settings.target_start||(target?.end??null)!==r.settings.target_end)throw Error();
   const cfg={...settings,analysis_as_of:r.analysis_as_of,mode:r.mode,series_scope:settings.series_scope??"covered_market_interval"};
   const eligible=cfg.mode==="point_in_time"&&cfg.series_scope==="covered_market_interval"&&target?.coverage==="full"&&Number.isFinite(Date.parse(obs.available_at))&&Date.parse(obs.available_at)<=tau;
   const e=stochasticReport(r.knowledge_id,bs,target,cfg,eligible);
   if(!eq(e,r.settings.stochastic_evidence))throw Error();
   if(r.applicability==="candidate"){
    if(!eligible||e.state!=="pass"||cfg.statistics_window===undefined||cfg.ou_train_count===undefined||cfg.ou_lag===undefined||cfg.ou_horizon_steps===undefined||cfg.ou_max_abs_residual_acf===undefined)throw Error();
    const v=k=>r.conclusions.find(c=>c.output_id===k)?.value;
    if(r.knowledge_id==="T-0009"){if(!eq(v("reversion_rate"),e.evidence.kappa)||!eq(v("half_life"),e.evidence.half_life)||!eq(v("conditional_mean"),e.evidence.conditional_mean))throw Error()}
    else if(r.knowledge_id==="A-0001"){if(v("applicability")!=="candidate")throw Error()}
    else throw Error();
   }
  }catch{err("/settings/stochastic_evidence","STOCHASTIC_EVIDENCE_MISMATCH")}
 }else if(r.applicability==="candidate"&&["T-0009","T-0012","T-0022","A-0001"].includes(r.knowledge_id))err("/settings/stochastic_evidence","STOCHASTIC_EVIDENCE_REQUIRED");
 if(["T-0008","T-0010","T-0013","T-0014","A-0002"].includes(r.knowledge_id)&&r.settings.statistical_evidence!==null&&r.settings.statistical_evidence!==undefined){
  try{
   const bs=fs.get("result:bar.ohlcv")?.value?.aggregation?.bars??[];
   const tau=Date.parse(r.analysis_as_of),ended=bs.filter(b=>b.elapsed==="ended"&&Date.parse(b.end)<=tau),target=settings.target_end===undefined?ended.at(-1):ended.find(b=>Date.parse(b.end)===Date.parse(settings.target_end));
   if((target?.start??null)!==r.settings.target_start||(target?.end??null)!==r.settings.target_end)throw Error();
   const cfg={...settings,analysis_as_of:r.analysis_as_of,mode:r.mode,series_scope:settings.series_scope??"covered_market_interval"};
   const eligible=cfg.mode==="point_in_time"&&cfg.series_scope==="covered_market_interval"&&target?.coverage==="full"&&Number.isFinite(Date.parse(obs.available_at))&&Date.parse(obs.available_at)<=tau;
   const e=statisticsReport(r.knowledge_id,bs,target,cfg,eligible);
   if(!eq(e,r.settings.statistical_evidence))throw Error();
   if(r.applicability==="candidate"){
    if(r.knowledge_id!=="T-0013")throw Error();
    const g=ar1Gate(e,cfg),m=e.evidence.model,v=k=>r.conclusions.find(c=>c.output_id===k)?.value;
    if(g.fit!=="pass"||g.diagnostics!=="pass"||!eligible||cfg.statistics_train_count===undefined||cfg.statistics_window===undefined||cfg.statistics_lag===undefined||!eq(v("parameters"),{method:m.method,phi:m.phi,intercept:m.intercept,residual_variance:m.residual_variance,train_count:m.train_count})||!eq(v("conditional_forecast"),{kind:"one_step_conditional_mean",origin:m.forecast_origin,step_seconds:cfg.interval_seconds,value:m.conditional_next}))throw Error();
   }
  }catch{err("/settings/statistical_evidence","STATISTICAL_EVIDENCE_MISMATCH")}
 }else if(r.applicability==="candidate"&&["T-0008","T-0010","T-0013","T-0014","A-0002"].includes(r.knowledge_id))err("/settings/statistical_evidence","STATISTICAL_EVIDENCE_REQUIRED");
 if(r.applicability==="candidate"&&["T-0038","T-0045","T-0042","T-0011"].includes(r.knowledge_id)){
  try{
   const val=k=>r.conclusions.find(c=>c.output_id===k)?.value;
   const e=r.settings.technical_evidence, cfg={...settings,mode:r.mode,series_scope:r.settings.series_scope},bar=fs.get("result:bar.ohlcv");
   const bs=bar?.value?.aggregation?.bars??[],target=bs.find(b=>b.start===r.settings.target_start&&b.end===r.settings.target_end);
   if(r.knowledge_id==="T-0038"||r.knowledge_id==="T-0045"){
    const from=settings.range_start??bs.find(b=>b.segment_index===target?.segment_index)?.start,end=settings.range_end??target?.end;
    const x=rangeEvidence(obs,from,end,r.analysis_as_of,cfg,r.knowledge_id==="T-0045");
    if(x.state!=="pass"||!eq(e,x.evidence))throw Error();
    if(r.knowledge_id==="T-0045"){if(!eq(val("volume_profile"),x.profile)||!eq(val("modal_bins"),x.modal))throw Error()}
    else{
     if(compare(fromRationalValue(val("vwap")),x.vwap)!==0)throw Error();
     if(x.last){if(compare(fromRationalValue(val("difference")),sub(x.last,x.vwap))!==0||compare(fromRationalValue(val("relative_difference")),sub(div(x.last,x.vwap),rational(1n)))!==0)throw Error()}
     else if(val("difference")!==null||val("relative_difference")!==null)throw Error();
    }
   }else if(r.knowledge_id==="T-0042"){
    const f=fs.get("result:ma.sma"),x=bollingerExact(bs,target,f.parameters.sma_window,parseDecimal(settings.bollinger_k??"2"),cfg.series_scope,settings.interval_seconds);
    if(!x||!eq(e,x.evidence)||val("position")!==x.position||!eq(val("z_score"),x.z?rationalValue(x.z):null)||!eq(val("band_width"),x.width?rationalValue(x.width):null))throw Error();
   }else{
    for(const [id,k] of [["volatility.realized","realized_volatility"],["volatility.atr","atr"]]){
     const f=fs.get("result:"+id),p=f?.value?.points?.find(x=>x.start===r.settings.target_start&&x.end===r.settings.target_end);
     if(val(k)!==null&&(!p||p.elapsed!=="ended"||p.quality!=="defined"||!eq(val(k),p.value)))throw Error();
    }
   }
  }catch{err("/settings/technical_evidence","TECHNICAL_EVIDENCE_MISMATCH")}
 }
 if(r.applicability==="candidate"&&!r.conclusions.some(c=>c.quality==="defined"))err("/conclusions","EMPTY_CANDIDATE");
 return {ok:!errors.length,errors};
}
function validateTheoryRun(run,schema,definitions,packet,settings){
 if(!run.ok)return {ok:false,errors:run.errors};
 const errors=run.results.flatMap(r=>validateTheoryResult(r,schema,definitions,packet,run.feature_results,settings).errors.map(e=>({...e,result_id:r.result_id})));
 return {ok:!errors.length,errors};
}
export {validateTheoryResult,validateTheoryRun};
