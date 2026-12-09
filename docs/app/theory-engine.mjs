import {validate} from "./validator.mjs";
import {microstructureReport} from "./microstructure-theories.mjs";
import {stochasticReport} from "./stochastic-theories.mjs";
import {statisticsReport,ar1Gate} from "./statistical-theories.mjs";
import {rangeEvidence,bollingerExact} from "./technical-theories.mjs";
import {runFeatures} from "./feature-engine.mjs";
import {validateDerived} from "./derived-validator.mjs";
import {rational,parseDecimal,fromRationalValue,rationalValue,sub,compare,add,div,mul,mean} from "./arithmetic.mjs";
const VERSION="0.5.0";
const bindings=Object.freeze({"T-0016":{"features":[],"kind":"order_book"},"T-0017":{"features":[],"kind":"order_book"},"T-0007":{"features":[],"kind":"order_book"},"T-0031":{"features":[],"kind":"order_book"},"T-0009":{"features":["bar.ohlcv"],"kind":"trades"},"T-0012":{"features":["bar.ohlcv"],"kind":"trades"},"T-0022":{"features":["bar.ohlcv"],"kind":"trades"},"A-0001":{"features":["bar.ohlcv"],"kind":"trades"},"T-0008":{"features":["bar.ohlcv"],"kind":"trades"},"T-0010":{"features":["bar.ohlcv"],"kind":"trades"},"T-0013":{"features":["bar.ohlcv"],"kind":"trades"},"T-0014":{"features":["bar.ohlcv"],"kind":"trades"},"A-0002":{"features":["bar.ohlcv"],"kind":"trades"},"T-0038":{"features":["bar.ohlcv"],"kind":"trades"},"T-0042":{"features":["ma.sma","bar.ohlcv"],"kind":"trades"},"T-0045":{"features":["bar.ohlcv"],"kind":"trades"},"T-0011":{"features":["volatility.realized","volatility.atr"],"kind":"trades"},"T-0039":{"features":["ma.sma","ma.deviation"],"kind":"trades"},"T-0040":{"features":["oscillator.rsi"],"kind":"trades"},"T-0041":{"features":["oscillator.macd"],"kind":"trades"},"T-0043":{"features":["price.channel","bar.ohlcv"],"kind":"trades"},"T-0044":{"features":["volume.relative","trade.count"],"kind":"trades"},"T-0006":{"features":["book.spread","book.midpoint","book.relative_spread"],"kind":"order_book"},"T-0015":{"features":["book.depth_imbalance"],"kind":"order_book"}});
const unique=a=>[...new Set(a)],copy=x=>JSON.parse(JSON.stringify(x)),R=fromRationalValue,rv=rationalValue;
const zero=rational(0n);
function and3(states){
 if(!Array.isArray(states)||states.some(x=>!["pass","fail","unknown"].includes(x)))throw Error("INVALID_CHECK_STATE");
 return states.includes("fail")?"fail":states.length&&states.every(x=>x==="pass")?"pass":"unknown";
}
function applicability(data,model){
 const x=and3([data,model==="not_applicable"?"pass":model]);
 return x==="pass"?"candidate":x==="fail"?"not_applicable":"undetermined";
}
const instant=s=>typeof s==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(s)?Date.parse(s):NaN;
const good=x=>x?.quality==="defined"&&x.value!==null;
const exact=x=>{try{return R(x)}catch{return null}};
const bound=(v,a,b)=>!!v&&compare(v,rational(BigInt(a)))>=0&&compare(v,rational(BigInt(b)))<=0;
const windowOK=n=>Number.isSafeInteger(n)&&n>=1&&n<=500;
const pair=(a,b)=>a&&b&&a.start===b.start&&a.end===b.end&&a.segment_index===b.segment_index;
function classifyReasons(reasons){
 const hard=["INVALID_SETTINGS","INVALID_WINDOW","INVALID_DEPTH","INVALID_MULTIPLIER","LOCKED_OR_CROSSED_BOOK","UNAVAILABLE_AS_OF","STALE_OBSERVATION","CONFLICTING_SOURCE"];
 return reasons.some(x=>hard.includes(x))?"fail":"unknown";
}
function runTheories(packet,observationSchema,derivedSchema,definitions,settings,requests=null){
 const err=message=>({ok:false,errors:[{message}],results:[],feature_results:[]});
 if(!settings||typeof settings.input_packet_ref!=="string"||!settings.input_packet_ref.trim())return err("INPUT_PACKET_REF_REQUIRED");
 if(!definitions||definitions.version!=="0.1"||!Array.isArray(definitions.specifications)||!definitions.predicate_contracts)return err("INVALID_THEORY_DEFINITIONS");
 const specs=definitions.specifications,ids=specs.map(s=>s.knowledge_id);
 if(new Set(ids).size!==ids.length||specs.some(s=>s.definition_version!=="0.1"||!Array.isArray(s.conditions)||!Array.isArray(s.outputs)||!Array.isArray(s.common_predicates)||[...s.common_predicates,...s.conditions.map(c=>c.predicate)].some(p=>!Object.hasOwn(definitions.predicate_contracts,p))))return err("INVALID_THEORY_DEFINITIONS");
 if(requests!==null&&(!Array.isArray(requests)||!requests.length||requests.some(id=>!ids.includes(id))))return err("INVALID_THEORY_REQUEST");
 const selected=specs.filter(s=>requests===null||requests.includes(s.knowledge_id));
 const validation=validate(packet,observationSchema);
 if(!validation.ok)return {ok:false,errors:validation.errors,results:[],feature_results:[]};
 if(packet.dataset_kind==="mixed")return err("MIXED_DATASET");
 const mode=settings.mode??"exploratory",asOf=settings.analysis_as_of===undefined?packet.analysis_as_of:settings.analysis_as_of;
 if(!["exploratory","point_in_time"].includes(mode)||asOf!==null&&!Number.isFinite(instant(asOf)))return err("INVALID_SETTINGS");
 const obs=packet.observations.find(o=>o.id===settings.observation_id);
 if(!obs)return err("OBSERVATION_REQUIRED");
 const ins=packet.instruments.find(i=>i.id===obs.instrument_id),scope=settings.series_scope??"covered_market_interval";
 const config={...copy(settings),mode,analysis_as_of:asOf,series_scope:scope};
 // The internal feature run is the only source of feature evidence; imported or caller-supplied statuses cannot pass a gate.
 const req=unique(selected.flatMap(s=>{const b=bindings[s.knowledge_id];return b?.kind===obs.kind?b.features:[]}));
 let fr=[],featureError=null;
 if(req.length){
  const run=runFeatures(packet,observationSchema,config,req);
  if(!run.ok)featureError=run.errors.map(e=>e.message).join(", ");
  else{
   fr=run.results;
   for(const f of fr){const v=validateDerived(f,derivedSchema);if(!v.ok)return err("DERIVED_VALIDATION_FAILED:"+f.result_id)}
  }
 }
 const fmap=new Map(fr.map(f=>[f.result_id,f])),get=id=>fmap.get("result:"+id),bar=get("bar.ohlcv"),bars=bar?.value?.aggregation?.bars??[];
 // Target the last ended slot, not the last nonmissing observation; explicit target_end must match exactly.
 const tau=instant(asOf);
 const ended=bars.filter(b=>b.elapsed==="ended"&&Number.isFinite(tau)&&instant(b.end)<=tau);
 const target=settings.target_end===undefined?ended.at(-1):ended.find(b=>instant(b.end)===instant(settings.target_end));
 const priceUnit=ins?.currency&&ins?.quantity_unit?ins.currency+"/"+ins.quantity_unit:null;
 const results=[];
 for(const s of selected){
  const id=s.knowledge_id,b=bindings[id],compatible=!!b&&b.kind===obs.kind;
  const checks=[],outputs=new Map(),used=new Set();let technicalEvidence=null,statisticalEvidence=null,stochasticEvidence=null,microstructureEvidence=null;let observationRefs=[obs.id];
  const record=(predicate,subject,state,reason,refs=[],axis=definitions.predicate_contracts[predicate]?.axis??"data")=>{
   const check_id="check:"+String(checks.length+1);
   checks.push({check_id,predicate,subject,axis,state,evidence_refs:unique(refs),reason});return state;
  };
  const recordOut=(name,value,unit,refs,scopeOverride)=>outputs.set(name,{value,unit,refs:unique(refs),scope:scopeOverride??(obs.kind==="order_book"?"snapshot":scope)});
  const resolve=id=>{const f=get(id);if(f)used.add(f.result_id);return f};
  const refsFor=(...fs)=>fs.filter(Boolean).map(f=>f.result_id);
  const point=f=>f?.quality==="defined"&&target?f.value?.points?.find(p=>pair(p,target)&&p.elapsed==="ended"&&(scope==="observed_rows"||p.coverage==="full"&&p.value_scope==="covered_market_interval")):undefined;
  const featureCheck=(f,p)=>p&&good(p)?exact(p.value):null;
  const references=()=>[obs.id,...used];
  const contextState=()=>{
   if(!ins?.currency||!ins?.quantity_unit||!ins?.venue)return "unknown";
   if(fr.some(f=>f.instrument_id!==obs.instrument_id||f.dataset_kind!==packet.dataset_kind||f.input_packet_ref!==config.input_packet_ref||f.source_observation_ids.length!==1||f.source_observation_ids[0]!==obs.id||f.analysis_as_of!==asOf||f.parameters.mode!==mode||f.parameters.series_scope!==scope||f.parameters.observation_id!==obs.id||Object.entries(config).some(([k,v])=>!(k==="ema_window"&&f.result_id.startsWith("result:ma.ema@"))&&JSON.stringify(f.parameters[k])!==JSON.stringify(v))||f.source_ids.length!==obs.source_ids.length||f.source_ids.some(x=>!obs.source_ids.includes(x))))return "fail";
   return "pass";
  };
  const dataScope=()=>{
   if(!["covered_market_interval","observed_rows"].includes(scope)||mode==="point_in_time"&&scope==="observed_rows")return ["fail","INVALID_SCOPE"];
   if(mode==="point_in_time"&&(!Number.isFinite(tau)||!Number.isFinite(instant(obs.available_at))))return ["unknown","UNKNOWN_AVAILABILITY"];
   if(mode==="point_in_time"&&instant(obs.available_at)>tau)return ["fail","UNAVAILABLE_AS_OF"];
   if(obs.kind==="order_book"){
    const t=instant(obs.market_time.value),span=obs.market_time.precision==="second"?1000:obs.market_time.precision==="minute"?60000:0,age=config.max_book_age_seconds;
    if(!Number.isFinite(tau)||!Number.isFinite(t)||!span||obs.market_time.basis==="unknown"||!Number.isSafeInteger(age)||age<0)return ["unknown","BOOK_TIME_OR_AGE_REQUIRED"];
    if(t+span>tau||Number.isFinite(instant(obs.available_at))&&instant(obs.available_at)>tau)return ["fail","UNAVAILABLE_AS_OF"];
    if(tau-t>age*1000)return ["fail","STALE_OBSERVATION"];
    return ["pass",mode==="exploratory"?"SNAPSHOT_EXPLORATORY":"SNAPSHOT_TIME_CHECKED"];
   }
   if(obs.kind!=="trades")return ["unknown","UNSUPPORTED_OBSERVATION"];
   if(!target)return ["unknown","TARGET_ENDED_BAR_REQUIRED"];
   if(!Number.isSafeInteger(config.interval_seconds)||instant(target.end)-instant(target.start)!==config.interval_seconds*1000)return ["unknown","FULL_WIDTH_TARGET_REQUIRED"];
   if(scope==="covered_market_interval"&&target.coverage!=="full")return ["unknown","COVERAGE_NOT_CONFIRMED"];
   if(scope==="observed_rows"&&s.scope_policy!=="exploratory_observed_rows_allowed_or_verified_scope")return ["unknown","VERIFIED_SCOPE_REQUIRED"];
   return ["pass",scope==="observed_rows"?"OBSERVED_ROWS_ONLY":"COVERAGE_CHECKED_AT_TARGET"];
  };
  record("valid_input","観測検査", "pass","OBSERVATION_VALIDATED",[obs.id]);
  record("context","同一入力・銘柄・出典・設定",contextState(),"CONTEXT_CHECK",[obs.id]);
  if(!b||!compatible||s.variant!==({ "T-0016":"best_quote_ofi","T-0017":"conditional_midpoint","T-0007":"impact_regression","T-0031":"fill_event_model","T-0009":"ou_mean_reversion","T-0012":"bayesian_update","T-0022":"first_passage","A-0001":"ou_applicability","T-0008":"random_walk_null","T-0010":"momentum_hypothesis","T-0013":"arma","T-0014":"garch_11","A-0002":"causal_change_detection","T-0038":"range_vwap_comparison","T-0042":"bollinger_position","T-0045":"volume_measure","T-0011":"realized_variability","T-0039":"moving_average_description","T-0040":"wilder_rsi","T-0041":"macd_components","T-0043":"prior_channel","T-0044":"relative_activity","T-0006":"snapshot_spread","T-0015":"snapshot_imbalance"}[id])){
   record("prereq","版付き判定実装","unknown",!b?"THEORY_NOT_IMPLEMENTED":!compatible?"OBSERVATION_KIND_REQUIRED":"VARIANT_NOT_SUPPORTED",[]);
   record("scope","観測範囲・時点","unknown","SCOPE_NOT_EVALUATED",[]);
   record("parameters","理論設定","unknown","PARAMETERS_NOT_EVALUATED",[]);
   for(const c of s.conditions)record(c.predicate,c.subject,"unknown","PREDICATE_NOT_IMPLEMENTED",[]);
  }else{
   if(obs.kind==="trades")resolve("bar.ohlcv");
   const [st,why]=dataScope();if(!["T-0038","T-0045"].includes(id))record("scope","対象範囲・情報時点",st,why,[obs.id]);
   record("valid_input","内部派生結果検査",featureError?classifyReasons(featureError.split(", ")):"pass",featureError??"DERIVED_VALIDATED",[obs.id]);
   const params=(f,key,def)=>f?.parameters?.[key]??config[key]??def;
   const param=(ok,subject)=>record("parameters",subject,ok===null?"unknown":ok?"pass":"fail",ok===null?"PARAMETERS_UNKNOWN":ok?"PARAMETERS_VALID":"INVALID_PARAMETERS");
   const need=(subject,items,rs=[])=>record("defined",subject,items.every(Boolean)?"pass":classifyReasons(rs),items.every(Boolean)?"DEFINED_AT_TARGET":rs.join(", ")||"VALUE_AT_TARGET_UNAVAILABLE",references());
   const continuity=(ok,subject)=>record("contiguous",subject,ok?"pass":"unknown",ok?"FEATURE_ENGINE_CONTIGUOUS_WINDOW":"WINDOW_NOT_CONFIRMED",references());
   const precise=(ok,subject)=>record("precision",subject,ok?"pass":"unknown",ok?"EXACT_RATIONAL":"COMPARISON_NOT_CERTIFIED",references());
   const positive=(v,subject)=>record("positive",subject,v===null?"unknown":compare(v,zero)>0?"pass":"fail",v===null?"DENOMINATOR_UNKNOWN":compare(v,zero)>0?"POSITIVE":"NONPOSITIVE",references());
   const reason=(f,p)=>unique([...(f?.reasons??[]),...(p?.reasons??[])]).filter(x=>!(mode==="exploratory"&&obs.kind==="trades"&&x==="UNAVAILABLE_AS_OF"));
   if(["T-0016","T-0017","T-0007","T-0031"].includes(id)){
    const e=microstructureReport(id,packet,obs,config);microstructureEvidence=e;observationRefs=e.evidence?.observation_ids??[obs.id];
    param(e.state==="fail"?false:e.evidence?.history?true:null,"板履歴・モデル設定");
    const h=e.evidence?.history,m=e.evidence?.model;
    // The v0.1 observation contract cannot independently certify every best-quote update or queue position.
    record("history","更新完全性・注文履歴", "unknown",id==="T-0031"?e.reason:h?"EVENT_COMPLETENESS_NOT_CERTIFIED":e.reason,observationRefs);
    if(s.conditions.some(c=>c.predicate==="normal_book"))record("normal_book","選択板の正常性",e.evidence?.snapshot?"pass":"unknown",e.reason,[obs.id]);
    if(s.conditions.some(c=>c.predicate==="defined"))record("defined","収録状態の遷移寄与",h?"pass":"unknown",e.reason,observationRefs);
    if(s.conditions.some(c=>c.predicate==="prereq"))record("prereq","完全更新OFI","unknown","EVENT_OFI_NOT_CERTIFIED",observationRefs);
    if(s.conditions.some(c=>c.predicate==="design"))record("design","時系列分割・推定仕様",m?.state==="pass"?"pass":m?.state==="fail"?"fail":"unknown",m?.reason??e.reason,observationRefs);
    if(s.conditions.some(c=>c.predicate==="sample"))record("sample","有効標本・統計的十分性","unknown","MODEL_SAMPLE_SUFFICIENCY_NOT_VALIDATED",observationRefs);
    if(s.conditions.some(c=>c.predicate==="fit"))record("fit","モデル推定","unknown",m?.state==="pass"?"DIAGNOSTIC_ESTIMATE_ONLY":e.reason,observationRefs);
    if(s.conditions.some(c=>c.predicate==="diagnostics"))record("diagnostics","回帰診断・頑健性","unknown","IMPACT_DIAGNOSTICS_NOT_VALIDATED",observationRefs);
    if(s.conditions.some(c=>c.predicate==="calibrated"))record("calibrated","独立校正","unknown","MODEL_CALIBRATION_REQUIRED",observationRefs);
   }else if(["T-0009","T-0012","T-0022","A-0001"].includes(id)){
    const a=resolve("bar.ohlcv"),eligible=st==="pass"&&scope==="covered_market_interval"&&mode==="point_in_time";
    const e=stochasticReport(id,bars,target,config,eligible);stochasticEvidence=e;
    const ev=e.evidence,pass=e.state==="pass",state=e.state==="fail"?"fail":pass?"pass":"unknown";
    // Invalid parameter values are distinguished from failures of the fitted model.
    const invalid=e.reason.startsWith("INVALID_")||e.reason.includes("_INVALID_");
    param(invalid?false:ev?true:null,"確率モデル設定");
    if(id==="T-0009"||id==="A-0001"){
     if(id==="T-0009"){
      record("contiguous","連続等幅価格標本",ev?"pass":"unknown",ev?"OU_SAMPLE_EXTRACTED":e.reason,refsFor(a));
      record("sample","学習30以上・留保10以上",ev?.train_count>=30&&ev?.holdout_count>=10?"pass":"unknown","OU_OPERATIONAL_SAMPLE_FLOOR",refsFor(a));
      const fit=ev?.kappa?"pass":e.reason==="OU_PHI_OUTSIDE_OPEN_UNIT_INTERVAL"?"fail":"unknown";
      record("fit","離散遷移係数・正の残差分散",fit,e.reason,refsFor(a));
     }else record("prereq","OU推定結果",ev?.kappa?"pass":state==="fail"?"fail":"unknown",e.reason,refsFor(a));
     record("design","明示の窓・学習分割・診断基準",config.statistics_window!==undefined&&config.ou_train_count!==undefined&&config.ou_lag!==undefined&&config.ou_horizon_steps!==undefined&&config.ou_max_abs_residual_acf!==undefined?"pass":"unknown","EXPLICIT_OU_DESIGN_REQUIRED",refsFor(a));
     record("diagnostics","残差自己相関の運用診断",pass?"pass":e.reason==="OU_RESIDUAL_ACF_LIMIT_EXCEEDED"?"fail":"unknown",e.reason,refsFor(a));
     if(pass&&id==="T-0009"){recordOut("reversion_rate",ev.kappa,"1/time",refsFor(a),"conditional_model");recordOut("half_life",ev.half_life,"time",refsFor(a),"conditional_model");recordOut("conditional_mean",ev.conditional_mean,"series_unit",refsFor(a),"conditional_model")}
     if(pass&&id==="A-0001")recordOut("applicability","candidate","1",refsFor(a),"conditional_model");
    }else if(id==="T-0012"){
     record("positive","正の事前分布と正規化",pass?"pass":invalid?"fail":"unknown",e.reason,refsFor(a));
     record("design","符号事象と明示のBeta事前",pass&&config.statistics_window!==undefined?"pass":"unknown","EXPLICIT_PRIOR_AND_WINDOW_REQUIRED",refsFor(a));
     record("fit","共役分布の厳密更新",pass?"pass":"unknown",e.reason,refsFor(a));
     record("calibrated","交換可能性・予測校正","unknown","BETA_BERNOULLI_PREDICTIVE_CALIBRATION_REQUIRED",refsFor(a));
    }else{
     record("prereq","OU推定と診断",pass?"pass":e.reason.startsWith("OU_PREREQUISITE_")?state:"unknown",e.reason,refsFor(a));
     record("fit","離散OU遷移シミュレーション",pass?"pass":"unknown",e.reason,refsFor(a));
     record("calibrated","連続初到達と市場校正","unknown","DISCRETE_MONITORING_ONLY_CALIBRATION_REQUIRED",refsFor(a));
    }
   }else if(["T-0008","T-0010","T-0013","T-0014","A-0002"].includes(id)){
    const a=resolve("bar.ohlcv"),eligible=st==="pass"&&scope==="covered_market_interval"&&mode==="point_in_time";
    const e=statisticsReport(id,bars,target,config,eligible);statisticalEvidence=e;
    param(e.state==="fail"?false:e.state==="pass"?true:null,"統計窓・ラグ・学習分割");
    record("contiguous","連続等幅終了足",e.state==="pass"?"pass":"unknown",e.reason,refsFor(a));
    if(s.conditions.some(c=>c.predicate==="sample"))record("sample","標本条件",e.state==="pass"&&e.evidence.train_count>=30&&e.evidence.holdout_count>=10?"pass":"unknown","OPERATIONAL_SAMPLE_FLOOR_30_TRAIN_10_HOLDOUT",refsFor(a));
    if(s.conditions.some(c=>c.predicate==="design"))record("design","時間順分割と固定仕様",e.state==="pass"&&config.statistics_train_count!==undefined&&config.statistics_window!==undefined&&config.statistics_lag!==undefined?"pass":"unknown","EXPLICIT_WINDOW_LAG_SPLIT_REQUIRED",refsFor(a));
    if(id==="T-0013"){
     const g=ar1Gate(e,config);
     record("fit","AR(1) OLS・係数制約",g.fit,g.reason,refsFor(a));
     record("diagnostics","学習残差の事前指定自己相関上限",g.diagnostics,g.reason,refsFor(a));
     const m=e.evidence?.model;
     if(g.fit==="pass"&&g.diagnostics==="pass"){
      recordOut("parameters",{method:m.method,phi:m.phi,intercept:m.intercept,residual_variance:m.residual_variance,train_count:m.train_count},"mixed",refsFor(a),"conditional_model");
      recordOut("conditional_forecast",{kind:"one_step_conditional_mean",origin:m.forecast_origin,step_seconds:config.interval_seconds,value:m.conditional_next},"1",refsFor(a),"conditional_model");
     }
    }else if(id==="T-0014"){
     record("fit","制約付き分散ターゲティング格子探索","unknown",e.evidence?.model?.state==="computed"?"GRID_FIT_NOT_CONTINUOUS_MLE":"GARCH_FIT_UNAVAILABLE",refsFor(a));
     record("diagnostics","標準化残差・分散診断","unknown","GARCH_DIAGNOSTICS_NOT_VALIDATED",refsFor(a));
    }else if(id==="T-0008"){
     record("diagnostics","増分診断","unknown","LJUNG_BOX_STATISTIC_ONLY_NO_NULL_REJECTION",refsFor(a));
    }else if(id==="A-0002"){
     record("calibrated","閾値校正","unknown","CUSUM_FALSE_ALARM_CALIBRATION_REQUIRED",refsFor(a));
    }else{
     record("prereq","モメンタムの独立予測検証","unknown","MOMENTUM_PREDICTIVE_TEST_NOT_IMPLEMENTED",refsFor(a));
    }
   }else if(id==="T-0038"||id==="T-0045"){
    const a=resolve("bar.ohlcv");
    const end=config.range_end??target?.end;
    // Range default is from selected segment start, through target bar end (exclusive).
    const from=config.range_start??a?.value?.aggregation?.bars?.find(v=>v.segment_index===target?.segment_index)?.start;
    const e=rangeEvidence(obs,from,end,asOf,config,id==="T-0045");technicalEvidence=e.evidence;
    param(e.state==="fail"?false:e.state==="unknown"&&!e.evidence?null:true,"期間・価格帯設定");
    record("scope","期間全体の観測範囲",e.state,e.reason,[obs.id]);
    need("期間価格・数量",e.state==="pass"?[e.evidence]:[null],[]);
    positive(e.total??null,"期間数量和");
    if(id==="T-0038"){
     const w=e.vwap??null,p=e.last??null;
     need("期間VWAP",[w],[]);positive(w,"VWAP");precise(!!w,"厳密期間VWAP");
     if(w)recordOut("vwap",rv(w),priceUnit,[obs.id]);
     if(w&&p){recordOut("difference",rv(sub(p,w)),priceUnit,[obs.id]);recordOut("relative_difference",rv(sub(div(p,w),rational(1n))),"1",[obs.id])}
    }else if(e.state==="pass"){
     recordOut("volume_profile",e.profile,"1",[obs.id]);recordOut("modal_bins",e.modal,priceUnit,[obs.id]);
    }
   }else if(id==="T-0042"){
    const f=resolve("ma.sma"),a=resolve("bar.ohlcv"),n=params(f,"sma_window",20);
    let k=null;try{k=parseDecimal(config.bollinger_k??"2")}catch{}
    const valid=windowOK(n)&&n>=2&&k!==null&&compare(k,zero)>=0;
    param(valid,"Bollinger window / multiplier");
    const e=valid?bollingerExact(bars,target,n,k,scope,config.interval_seconds):null;
    need("連続終値・厳密分散",[e],[]);continuity(!!e,"同一区間の連続n足");precise(!!e,"二乗比較");
    if(e){technicalEvidence=e.evidence;recordOut("position",e.position,"1",refsFor(a,f));if(e.z)recordOut("z_score",rv(e.z),"1",refsFor(a,f));if(e.width)recordOut("band_width",rv(e.width),priceUnit,refsFor(a,f))}
   }else if(id==="T-0011"){
    const f=resolve("volatility.realized"),g=resolve("volatility.atr"),p=point(f),q=point(g),x=good(p)&&p.value?.kind==="approximate"&&p.value.method==="binary64_realized_volatility"&&Number.isFinite(p.value.number)&&p.value.number>=0?p.value:null,y=featureCheck(g,q);
    param(windowOK(params(f,"volatility_window",20))&&windowOK(params(g,"atr_window",14)),"RV / ATR windows");
    need("少なくとも一つの変動性指標",[x??y],unique([...reason(f,p),...reason(g,q)]));continuity(!!x||!!y,"各指標の必要窓");
    if(x)recordOut("realized_volatility",x,"1",refsFor(f));if(y)recordOut("atr",q.value,priceUnit,refsFor(g));
   }else if(id==="T-0039"){
    const f=resolve("ma.sma"),g=resolve("ma.deviation"),p=point(f),q=point(g),x=featureCheck(f,p),y=featureCheck(g,q);
    param(windowOK(params(f,"sma_window",20)),"SMA window");
    need("SMA・乖離率",[x,y],unique([...reason(f,p),...reason(g,q)]));
    continuity(!!x&&!!y&&pair(p,q),"SMAの必要窓");precise(!!x&&!!y,"SMA・乖離率");
    if(y)recordOut("deviation",q.value,"1",refsFor(g));
    const prev=f?.value?.points?.find(v=>v.end===p?.start&&v.segment_index===p?.segment_index),a=good(prev)?exact(prev.value):null;
    if(x&&a&&prev.elapsed==="ended"&&(scope==="observed_rows"||prev.coverage==="full"&&prev.value_scope==="covered_market_interval"))recordOut("slope",rv(sub(x,a)),priceUnit+"/bar",refsFor(f));
   }else if(id==="T-0040"){
    const f=resolve("oscillator.rsi"),p=point(f),x=featureCheck(f,p);
    let lo=null,hi=null;try{lo=parseDecimal(config.rsi_lower??"30");hi=parseDecimal(config.rsi_upper??"70")}catch{}
    const threshold=bound(lo,0,100)&&bound(hi,0,100)&&compare(lo,hi)<0;
    param(windowOK(params(f,"rsi_window",14))&&threshold,"RSI window / thresholds");
    need("RSI",[x],reason(f,p));continuity(!!x,"Wilderの連続窓");
    record("positive","G+L",x?"pass":"unknown",x?"POSITIVE_BY_RSI_FEATURE_CONTRACT":"DENOMINATOR_UNKNOWN",refsFor(f));precise(!!x&&!!threshold,"RSI閾値");
    if(x&&threshold&&bound(x,0,100)){recordOut("rsi",p.value,"percent",refsFor(f));recordOut("zone",compare(x,lo)<0?"below_lower":compare(x,hi)>0?"above_upper":"within_thresholds","1",refsFor(f))}
    else if(x)record("defined","RSIの値域","fail","OUT_OF_RANGE",refsFor(f));
   }else if(id==="T-0041"){
    const f=resolve("oscillator.macd"),p=point(f),component=k=>good(p?.value?.[k])?exact(p.value[k].value):null;
    const m=component("macd"),sg=component("signal"),h=component("histogram");
    const fast=params(f,"macd_fast",12),slow=params(f,"macd_slow",26),signal=params(f,"macd_signal",9);
    param([fast,slow,signal].every(windowOK)&&fast<slow,"MACD windows");
    need("MACD線",[m],reason(f,p));continuity(!!m,"EMA初期化と連続性");precise(!!m,"MACD線");
    for(const [k,x] of [["macd",m],["signal",sg],["histogram",h]])if(x)recordOut(k,p.value[k].value,priceUnit,refsFor(f));
    const prev=f?.value?.points?.find(v=>v.end===p?.start&&v.segment_index===p?.segment_index),prior=good(prev?.value?.histogram)?exact(prev.value.histogram.value):null;
    if(prior&&h&&prev.elapsed==="ended"&&(scope==="observed_rows"||prev.coverage==="full"&&prev.value_scope==="covered_market_interval")){const a=compare(prior,zero),z=compare(h,zero);recordOut("crossing",a<=0&&z>0?"cross_above":a>=0&&z<0?"cross_below":"none","1",refsFor(f))}
   }else if(id==="T-0043"){
    const f=resolve("price.channel"),a=resolve("bar.ohlcv"),p=point(f),hi=good(p?.value?.upper)?exact(p.value.upper.value):null,lo=good(p?.value?.lower)?exact(p.value.lower.value):null;
    let c=null;try{if(good(target?.fields.close))c=parseDecimal(target.fields.close.value)}catch{}
    param(windowOK(params(f,"channel_window",20)),"prior channel window; strict inequality");
    need("直前チャネル・当足終値",[hi,lo,c],reason(f,p));continuity(!!hi&&!!lo&&!!c,"直前窓と比較足");precise(!!hi&&!!lo&&!!c,"チャネル比較");
    if(hi&&lo&&c){const above=compare(c,hi)>0,below=compare(c,lo)<0;recordOut("channel_position",above?"above":below?"below":"inside","1",refsFor(f,a));recordOut("distance",rv(above?sub(c,hi):below?sub(c,lo):zero),priceUnit,refsFor(f,a))}
   }else if(id==="T-0044"){
    const f=resolve("volume.relative"),g=resolve("trade.count"),p=point(f),q=point(g),x=featureCheck(f,p),n=featureCheck(g,q);
    param(windowOK(params(f,"volume_window",20)),"relative volume window");
    need("相対出来高・収録行数",[x,n],unique([...reason(f,p),...reason(g,q)]));continuity(!!x&&!!n&&pair(p,q),"直前窓と当足");
    record("positive","基準平均",x?"pass":"unknown",x?"POSITIVE_BY_RELATIVE_VOLUME_CONTRACT":"DENOMINATOR_UNKNOWN",refsFor(f));precise(!!x,"出来高比");
    if(x)recordOut("relative_volume",p.value,"1",refsFor(f));if(n)recordOut("row_count",q.value,"row",refsFor(g));
   }else if(id==="T-0006"){
    const fs=b.features.map(resolve),xs=fs.map(f=>good(f)?exact(f.value):null),ok=xs.every(Boolean),rs=unique(fs.flatMap(f=>f?.reasons??[]));
    param(config.max_book_age_seconds==null?null:Number.isSafeInteger(config.max_book_age_seconds)&&config.max_book_age_seconds>=0,"板鮮度上限");
    record("normal_book","最良気配・正常板",ok?"pass":classifyReasons(rs),ok?"NORMAL_BOOK_CHECKED":rs.join(", ")||"BOOK_UNKNOWN",references());
    positive(xs[1],"仲値");need("スプレッド・仲値・相対スプレッド",xs,rs);
    if(ok){for(const [i,k] of ["spread","midpoint","relative_spread"].entries())recordOut(k,fs[i].value,k==="relative_spread"?"1":priceUnit,refsFor(fs[i]))}
    const e=microstructureReport(id,packet,obs,config);microstructureEvidence=e;
    if(e.state==="pass"){const x=e.evidence.snapshot;recordOut("weighted_midpoint",x.weighted_midpoint,priceUnit,[obs.id]);recordOut("best_imbalance",x.best_imbalance,"1",[obs.id]);recordOut("weighted_displacement",x.weighted_displacement,priceUnit,[obs.id])}
   }else if(id==="T-0015"){
    const f=resolve("book.depth_imbalance"),x=good(f)?exact(f.value):null,rs=f?.reasons??[],k=params(f,"book_depth",5);
    param(Number.isSafeInteger(k)&&k>=1&&k<=1000?(config.max_book_age_seconds==null?null:Number.isSafeInteger(config.max_book_age_seconds)&&config.max_book_age_seconds>=0):false,"板深度・鮮度");
    record("normal_book","正常板",x?"pass":classifyReasons(rs),x?"NORMAL_BOOK_CHECKED":rs.join(", ")||"BOOK_UNKNOWN",references());
    record("depth","両側k水準",x?"pass":"unknown",x?"DEPTH_CHECKED":"DEPTH_NOT_CONFIRMED",references());
    record("positive","数量和",x?"pass":"unknown",x?"POSITIVE_BY_BOOK_FEATURE_CONTRACT":"DENOMINATOR_UNKNOWN",refsFor(f));need("板不均衡",[x],rs);
    if(x&&bound(x,-1,1))recordOut("imbalance",f.value,"1",refsFor(f));else if(x)record("defined","不均衡値域","fail","OUT_OF_RANGE",refsFor(f));
   }
   // No natural-language subject is executed; missing predicate bindings block acceptance.
   for(const p of unique([...s.common_predicates,...s.conditions.map(c=>c.predicate)]))if(!checks.some(c=>c.predicate===p))record(p,"未結合の必要条件","unknown","PREDICATE_NOT_IMPLEMENTED");
  }
  const data=and3(checks.filter(c=>c.axis==="data").map(c=>c.state)),modelChecks=checks.filter(c=>c.axis==="model"),model=modelChecks.length?and3(modelChecks.map(c=>c.state)):s.claim_kind==="model"?"unknown":"not_applicable",status=applicability(data,model);
  const conclusions=s.outputs.map(o=>{
   const x=outputs.get(o.name),defined=status==="candidate"&&!!x;
   return {output_id:o.name,claim_kind:s.claim_kind==="model"?"conditional_model":s.claim_kind,quality:defined?"defined":status==="not_applicable"?"invalid":"undefined",value:defined?x.value:null,unit:defined?x.unit:null,scope:defined?x.scope:"other",evidence_refs:defined?x.refs:[],reason:defined?"DEFINED_FOR_DECLARED_SCOPE":status==="candidate"?"OUTPUT_GUARD_NOT_MET_OR_NOT_IMPLEMENTED":status==="undetermined"?"APPLICABILITY_UNDETERMINED":"APPLICABILITY_FAILED"};
  });
  results.push({theory_result_version:"0.1",result_id:"theory:"+id+":"+s.variant,knowledge_id:id,variant:s.variant,definition_version:s.definition_version,implementation_version:VERSION,input_packet_ref:config.input_packet_ref,instrument_id:obs.instrument_id,dataset_kind:packet.dataset_kind,mode,analysis_as_of:asOf,settings:{...config,target_start:target?.start??null,target_end:target?.end??null,technical_evidence:technicalEvidence,statistical_evidence:statisticalEvidence,stochastic_evidence:stochasticEvidence,microstructure_evidence:microstructureEvidence,bound_feature_parameters:Object.fromEntries([...used].map(k=>[k,fmap.get(k).parameters]))},source_observation_ids:observationRefs,feature_result_ids:[...used],checks,data_status:data,model_status:model,applicability:status,predictive_validation:s.claim_kind==="descriptive"?"not_applicable":"not_evaluated",strategy_validation:"not_evaluated",conclusions,limitations:[s.limit,"適用候補は予測性能・収益性の確認ではない。",...(["T-0006","T-0016","T-0017","T-0007","T-0031"].includes(id)?["数量加重仲値は静的記述。履歴の完全性・真のOFI・因果効果・予測校正・約定確率は認定しない。"]:[]),...(["T-0009","T-0012","T-0022","A-0001"].includes(id)?["確率モデルは条件付き仮定。OUは価格水準・秒単位、残差自己相関は運用診断であり定常性・正規性の証明ではない。Beta更新と離散境界到達は未校正の内部レポート。"]:[]),...(["T-0008","T-0010","T-0013","T-0014","A-0002"].includes(id)?["時系列比較は事後的な診断。個々の過去予測起点での利用可能性・独立した予測性能は未検証。単純収益率を使用。"]:[]),...(mode==="exploratory"?["探索分析。資料が当時利用可能だったことを認定しない。"]:[]),...(scope==="observed_rows"?["収録行のみの記述。市場全体の完全性未確認。"]:[])]});
 }
 return {ok:true,errors:[],results,feature_results:fr,settings:config};
}
export {and3,applicability,runTheories};
