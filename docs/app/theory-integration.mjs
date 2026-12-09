import {runTheories,and3} from "./theory-engine.mjs";
import {validateTheoryRun} from "./theory-validator.mjs";
import {rational,fromRationalValue,parseDecimal,rationalValue,add,sub,mul,div,compare,mean} from "./arithmetic.mjs";
const R=fromRationalValue,rv=rationalValue,z=rational(0n),one=rational(1n),two=rational(2n);
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const unique=xs=>[...new Set(xs)];
const groups={
 price_description:["T-0038","T-0039","T-0040","T-0041","T-0042","T-0043","T-0047"],
 activity:["T-0044","T-0045","T-0046"],
 volatility:["T-0011","T-0014"],
 time_series:["T-0008","T-0009","T-0010","T-0013","T-0012","A-0002","A-0001"],
 microstructure:["T-0006","T-0015","T-0017","T-0016","T-0007","T-0031"],
 execution_strategy:["T-0022","T-0023","T-0001","T-0002","T-0030"],
 evaluation:["A-0003","A-0004","T-0034","T-0035","T-0036"]
};
// These are semantic relations, not executable natural-language inference.
const dependencies=[
 ["T-0009","A-0001","same_ou_diagnostic"],
 ["T-0009","T-0022","model_required_for_current_variant"],
 ["T-0022","T-0023","possible_model_input_not_sufficient"],
 ["T-0016","T-0007","complete_ofi_required"],
 ["T-0006","T-0017","static_quantity_not_forecast"],
 ["T-0006","T-0030","spread_not_total_cost"],
 ["T-0031","T-0030","fill_model_possible_input"],
 ["T-0001","T-0002","payoff_definition_required"],
 ["T-0030","T-0002","cost_definition_required"],
 ["T-0034","A-0003","independent_evaluation_required"],
 ["T-0035","A-0003","information_audit_required"],
 ["T-0036","A-0003","selection_bias_control_required"]
].map(([from,to,relation])=>({from,to,relation}));
const nonImplications=[
 {from:["T-0038","T-0039","T-0040","T-0042"],to:"T-0009",reason:"DEVIATION_OR_OSCILLATOR_NOT_MEAN_REVERSION_EVIDENCE"},
 {from:["T-0039","T-0041","T-0043","T-0010","T-0047"],to:"A-0003",reason:"PAST_PATTERN_NOT_PREDICTIVE_VALIDATION"},
 {from:["T-0011"],to:"T-0014",reason:"REALIZED_VOLATILITY_NOT_CONDITIONAL_VARIANCE"},
 {from:["T-0044"],to:"T-0046",reason:"LOCAL_ACTIVITY_NOT_INTRADAY_SEASONALITY"},
 {from:["T-0045"],to:"T-0047",reason:"VOLUME_CONCENTRATION_NOT_SUPPORT_RESISTANCE"},
 {from:["T-0006","T-0015"],to:"T-0016",reason:"STATIC_BOOK_NOT_EVENT_FLOW"},
 {from:["T-0006","T-0015"],to:"T-0017",reason:"STATIC_BOOK_NOT_CONDITIONAL_EXPECTATION"},
 {from:["T-0016","T-0007"],to:"T-0031",reason:"FLOW_NOT_QUEUE_FILL_PROBABILITY"},
 {from:["T-0022","T-0012"],to:"T-0002",reason:"MODEL_PROBABILITY_NOT_TRADING_WIN_RATE"}
];
const defined=(r,k)=>r?.applicability==="candidate"?r.conclusions.find(c=>c.output_id===k&&c.quality==="defined"):undefined;
const result=(run,id)=>run.results.find(r=>r.knowledge_id===id);
const cmp=(a,b)=>compare(R(a),R(b));
function graphCheck(defs){
 const ids=defs.specifications.map(s=>s.knowledge_id),flat=Object.values(groups).flat();
 if(new Set(ids).size!==ids.length||flat.length!==ids.length||new Set(flat).size!==flat.length||flat.some(id=>!ids.includes(id)))throw Error("RELATION_CATALOG_COVERAGE");
 for(const d of dependencies)if(!ids.includes(d.from)||!ids.includes(d.to))throw Error("UNKNOWN_DEPENDENCY");
 for(const d of nonImplications)if(!ids.includes(d.to)||d.from.some(id=>!ids.includes(id)))throw Error("UNKNOWN_NONIMPLICATION");
 // Only a directed semantic graph; not all relations are hard prerequisites.
 const visiting=new Set(),done=new Set();
 function visit(id){if(visiting.has(id))throw Error("RELATION_CYCLE");if(done.has(id))return;visiting.add(id);for(const e of dependencies.filter(x=>x.from===id))visit(e.to);visiting.delete(id);done.add(id)}
 ids.forEach(visit);return true;
}
function identityChecks(run){
 const tests=[],a=result(run,"T-0006"),b=result(run,"T-0015"),macd=result(run,"T-0041"),vw=result(run,"T-0038");
 const check=(id,refs,fn)=>{let state="unknown",reason="REQUIRED_OUTPUTS_UNDEFINED";try{const x=fn();if(x!==null){state=x?"pass":"fail";reason=x?"EXACT_IDENTITY_HOLDS":"EXACT_IDENTITY_VIOLATION"}}catch{reason="EXACT_COMPARISON_UNAVAILABLE"}tests.push({id,refs,state,reason})};
 const get=(r,k)=>defined(r,k)?.value;
 if(a){
  check("weighted_midpoint_identity",[a.result_id],()=>{const w=get(a,"weighted_midpoint"),m=get(a,"midpoint"),s=get(a,"spread"),i=get(a,"best_imbalance");return [w,m,s,i].every(Boolean)?compare(R(w),add(R(m),mul(div(R(s),two),R(i))))===0:null});
  check("relative_spread_identity",[a.result_id],()=>{const s=get(a,"spread"),m=get(a,"midpoint"),q=get(a,"relative_spread");return [s,m,q].every(Boolean)?compare(R(q),div(R(s),R(m)))===0:null});
 }
 if(a&&b&&(b.settings.book_depth??5)===1)check("best_depth_one_equivalence",[a.result_id,b.result_id],()=>{const x=get(a,"best_imbalance"),y=get(b,"imbalance");return x&&y?cmp(x,y)===0:null});
 if(macd)check("macd_histogram_identity",[macd.result_id],()=>{const x=get(macd,"macd"),y=get(macd,"signal"),h=get(macd,"histogram");return x&&y&&h?compare(R(h),sub(R(x),R(y)))===0:null});
 if(vw)check("vwap_relative_difference_identity",[vw.result_id],()=>{const w=get(vw,"vwap"),d=get(vw,"difference"),r=get(vw,"relative_difference");return w&&d&&r?compare(R(r),div(R(d),R(w)))===0:null});
 return tests;
}
function priceComparison(run,packet){
 const ar=result(run,"T-0013"),ou=result(run,"T-0009");
 const hold=reason=>({contract:"A-0003",state:"unknown",reason,loss:null,comparison:null,predictive_validation:"not_evaluated"});
 if(!ar||!ou)return hold("BOTH_MODEL_RESULTS_REQUIRED");
 if(!defined(ar,"conditional_forecast")||!defined(ou,"conditional_mean"))return hold("BOTH_MODELS_MUST_BE_APPLICABILITY_CANDIDATES");
 const a=ar.settings.statistical_evidence?.evidence,b=ou.settings.stochastic_evidence?.evidence,m=a?.model;
 if(!a||!b||!m||!eq(a.bar_starts,b.sample?.bar_starts)||m.train_end!==b.train_end||ar.settings.interval_seconds!==ou.settings.interval_seconds||m.holdout_count!==b.holdout_count||!eq(ar.source_observation_ids,ou.source_observation_ids))return hold("TRAIN_OR_HOLDOUT_CONTEXT_MISMATCH");
 try{
  const bars=run.feature_results.find(f=>f.result_id==="result:bar.ohlcv")?.value?.aggregation?.bars??[],map=new Map(bars.map(x=>[x.start,x]));
  const w=a.bar_starts.map(t=>map.get(t));
  if(w.some(x=>!x||x.elapsed!=="ended"||x.coverage!=="full"||x.fields.close.quality!=="defined"))return hold("COMMON_COMPLETE_PRICE_LABELS_REQUIRED");
  const ins=packet.instruments.find(i=>i.id===ar.instrument_id);if(!ins?.currency||!ins?.quantity_unit)return hold("PRICE_UNIT_REQUIRED");
  const xs=w.map(x=>parseDecimal(x.fields.close.value)),split=b.train_count;
  if(split!==m.train_count+1||split<3||xs.length-split!==m.holdout_count||w[split-1].end!==m.train_end)return hold("TRAIN_BOUNDARY_MISMATCH");
  const ap=R(m.phi),ac=R(m.intercept),bp=R(b.phi),bc=R(b.intercept),sq=x=>mul(x,x);
  const forecast=(i)=>{const r=sub(div(xs[i-1],xs[i-2]),one);return [mul(xs[i-1],add(one,add(ac,mul(ap,r)))),add(bc,mul(bp,xs[i-1])),xs[i-1]]};
  const errors=[[],[],[]],labels=[];
  for(let i=split;i<xs.length;i++){const f=forecast(i);for(let j=0;j<3;j++)errors[j].push(sq(sub(xs[i],f[j])));labels.push({origin:w[i-1].end,target:w[i].end})}
  const l=errors.map(mean),comparison=compare(l[0],l[1]);
  // A paired retrospective diagnostic is NOT independent evaluation under the A-0003 output guard.
  return {contract:"A-0003",state:"diagnostic_only",reason:"COMMON_ONE_STEP_PRICE_MSE_RETROSPECTIVE",loss:{target:"next_bar_close",horizon_seconds:ar.settings.interval_seconds,loss_function:"squared_price_error",loss_unit:"("+ins.currency+"/"+ins.quantity_unit+")^2",train_end:m.train_end,labels,ar1:rv(l[0]),ou:rv(l[1]),last_price_baseline:rv(l[2]),ar1_minus_ou:rv(sub(l[0],l[1])),ar1_minus_baseline:rv(sub(l[0],l[2])),ou_minus_baseline:rv(sub(l[1],l[2])),sample_order:comparison<0?"ar1_lower":comparison>0?"ou_lower":"equal"},comparison:null,predictive_validation:"not_evaluated",uncertainty:null};
 }catch{return hold("EXACT_COMPARISON_UNAVAILABLE")}
}
function modelContrast(run){
 const ar=result(run,"T-0013"),ou=result(run,"T-0009"),a=defined(ar,"conditional_forecast"),b=defined(ou,"conditional_mean");
 const no=reason=>({state:"not_comparable",reason});
 if(!a||!b)return no("DEFINED_CONDITIONAL_FORECASTS_REQUIRED");
 const e=ou.settings.stochastic_evidence?.evidence,m=ar.settings.statistical_evidence?.evidence?.model;
 if(e?.horizon_steps!==1||a.value.origin!==e.forecast_origin||a.value.step_seconds!==e.step_seconds||m?.train_end!==e.train_end||!eq(ar.settings.statistical_evidence?.evidence?.bar_starts,e.sample?.bar_starts)||!eq(ar.source_observation_ids,ou.source_observation_ids))return no("FORECAST_ORIGIN_HORIZON_OR_TRAINING_MISMATCH");
 try{const last=R(e.last_price),x=R(a.value.value),y=sub(div(R(b.value),last),one);if(last.n<=0n)return no("POSITIVE_REFERENCE_PRICE_REQUIRED");
  const sign=v=>v.n<0n?"negative":v.n>0n?"positive":"zero";
  return {state:compare(x,y)===0?"same_estimate":sign(x)===sign(y)?"different_same_direction":"different_direction",reason:"DISTINCT_CONDITIONAL_MODELS_NOT_LOGICAL_CONTRADICTION",origin:e.forecast_origin,horizon_seconds:e.step_seconds,ar1_return:rv(x),ou_implied_return:rv(y),ar1_direction:sign(x),ou_direction:sign(y),logical_contradiction:false,predictive_validation:"not_evaluated"};
 }catch{return no("EXACT_COMPARISON_UNAVAILABLE")}
}
function sharedEvidence(packet,runs){
 const index=new Map(packet.observations.map(o=>[o.id,o])),obs=new Map(),sources=new Map();
 const add=(map,k,ref)=>{if(!map.has(k))map.set(k,new Set());map.get(k).add(ref)};
 for(const r of runs)for(const x of r.run.results)if(x.applicability==="candidate"&&x.conclusions.some(c=>c.quality==="defined")){
  const ref=r.run_id+"/"+x.result_id;
  for(const id of x.source_observation_ids){add(obs,id,ref);for(const s of index.get(id)?.source_ids??[])add(sources,s,ref)}
 }
 const pack=map=>[...map].filter(([,v])=>v.size>1).map(([id,v])=>({id,result_refs:[...v]}));
 return {shared_observations:pack(obs),shared_sources:pack(sources),independence:"not_established",note:"Shared provenance is evidence overlap, not a statistical dependence test; disjoint provenance does not establish independence."};
}
function requiredGate(runs,requirements,identities){
 const fail=reason=>({contract:"A-0004",state:"hold",reason,checks:[]});
 if(!Array.isArray(requirements)||!requirements.length)return fail("REQUIRED_OUTPUT_SET_NOT_SPECIFIED");
 if(requirements.length>100||requirements.some(q=>!q||typeof q.run_id!=="string"||typeof q.knowledge_id!=="string"||typeof q.output_id!=="string"||!["defined","predictive_validated"].includes(q.level)))return fail("INVALID_REQUIREMENT");
 if(new Set(requirements.map(q=>JSON.stringify([q.run_id,q.knowledge_id,q.output_id,q.level]))).size!==requirements.length)return fail("DUPLICATE_REQUIREMENT");
 const checks=requirements.map(q=>{
  const r=runs.find(x=>x.run_id===q.run_id),x=r&&result(r.run,q.knowledge_id),c=defined(x,q.output_id);
  let state="unknown",reason="REQUIRED_RESULT_MISSING";
  if(x){if(x.applicability==="not_applicable"){state="fail";reason="THEORY_NOT_APPLICABLE"}else if(!c)reason="REQUIRED_OUTPUT_UNDEFINED";else if(q.level==="predictive_validated"){state=x.predictive_validation==="failed"?"fail":x.predictive_validation==="passed"?"pass":"unknown";reason="PREDICTIVE_VALIDATION_"+x.predictive_validation.toUpperCase()}else{state="pass";reason="DEFINED_OUTPUT_ONLY"}}
  return {...q,state,reason};
 });
 const requiredRuns=unique(requirements.map(x=>x.run_id)),selected=runs.filter(r=>requiredRuns.includes(r.run_id));
 // Do not combine asynchronous or differently scoped model contexts as if they were synchronized.
 const base=selected[0]?.run.settings,contextOK=selected.length===requiredRuns.length&&selected.every(r=>eq(r.run.settings,base)&&r.run.results[0]?.instrument_id===selected[0].run.results[0]?.instrument_id);
 if(!contextOK)checks.push({run_id:"integration",knowledge_id:"A-0004",output_id:"context",level:"defined",state:"unknown",reason:"JOINT_CONTEXT_NOT_ALIGNED"});
 if(identities.some(x=>requiredRuns.includes(x.run_id)&&x.checks.some(y=>y.state==="fail")))checks.push({run_id:"integration",knowledge_id:"A-0004",output_id:"identity",level:"defined",state:"fail",reason:"EXACT_IDENTITY_VIOLATION"});
 const state=and3(checks.map(x=>x.state));
 return {contract:"A-0004",state:state==="pass"?"requirements_met":"hold",reason:state==="pass"?"DECLARED_OUTPUT_REQUIREMENTS_ONLY":"REQUIRED_CONDITION_NOT_PASSED",checks};
}
function runTheoryIntegration(packet,schemas,definitions,plans,requirements=[]){
 const fail=message=>({ok:false,errors:[{message}],runs:[],report:null});
 try{
  graphCheck(definitions);
  if(!Array.isArray(plans)||plans.length<1||plans.length>8||plans.some(p=>!p||typeof p.run_id!=="string"||!(/^[A-Za-z0-9_.:-]{1,80}$/).test(p.run_id)||!p.settings)||new Set(plans.map(p=>p.run_id)).size!==plans.length)return fail("INVALID_INTEGRATION_PLANS");
  if(plans.some(p=>p.settings.input_packet_ref!==plans[0].settings.input_packet_ref))return fail("PACKET_REFERENCE_MISMATCH");
  const runs=[];
  for(const p of plans){const run=runTheories(packet,schemas.observation,schemas.derived,definitions,p.settings,p.requests??null);if(!run.ok)return fail("THEORY_RUN_FAILED:"+p.run_id+":"+JSON.stringify(run.errors));const v=validateTheoryRun(run,schemas.theory,definitions,packet,p.settings);if(!v.ok)return fail("THEORY_VALIDATION_FAILED:"+p.run_id+":"+JSON.stringify(v.errors));runs.push({run_id:p.run_id,run})}
  const identities=runs.map(r=>({run_id:r.run_id,checks:identityChecks(r.run)}));
  const relations=runs.map(r=>({run_id:r.run_id,dependencies:dependencies.map(d=>({...d,from_status:result(r.run,d.from)?.applicability??"not_requested",to_status:result(r.run,d.to)?.applicability??"not_requested"})),non_implications:nonImplications.filter(d=>d.from.some(id=>result(r.run,id)))}));
  const report={version:"0.1",kind:"theory_integration",input_packet_ref:plans[0].settings.input_packet_ref,groups,relations,identities,shared_evidence:sharedEvidence(packet,runs),model_comparisons:runs.map(r=>({run_id:r.run_id,loss:priceComparison(r.run,packet),forecast_contrast:modelContrast(r.run)})),abstention:requiredGate(runs,requirements,identities),limitations:["No majority vote, aggregate confidence, trading decision or independent performance certification.","Exact identities apply only to the declared outputs in one validated run. Different conditional models can disagree without logical contradiction.","Cross-run source overlap is tracked; numerical comparison is restricted to aligned outputs within one run."]};
  return {ok:true,errors:[],runs,report};
 }catch(e){return fail("INTEGRATION_ERROR:"+e.message)}
}
// Replay rather than trusting imported success flags; same runtime/settings required.
function validateIntegration(saved,packet,schemas,definitions,plans,requirements=[]){
 const fresh=runTheoryIntegration(packet,schemas,definitions,plans,requirements);
 return fresh.ok&&eq(saved,fresh)?{ok:true,errors:[]}:{ok:false,errors:[{message:"INTEGRATION_REPLAY_MISMATCH"}]};
}
export {graphCheck,identityChecks,priceComparison,modelContrast,sharedEvidence,requiredGate,runTheoryIntegration,validateIntegration};
