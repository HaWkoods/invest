import {computeWindow} from "./window-features.mjs";
import {computeBarFeature,computeVolatility,boardContext,computeBook} from "./basic-features.mjs";
import {registry} from "./feature-registry.mjs";
import {validate} from "./validator.mjs";
import {aggregateTicks} from "./tick-aggregation.mjs";
import {rationalValue,parseDecimal} from "./arithmetic.mjs";
// Dependencies are feature definitions, not evidence that a model predicts prices.
function planFeatures(reg,requests){
 if(!Array.isArray(reg)||!Array.isArray(requests)||!requests.length)throw Error("INVALID_REQUEST");
 const map=new Map();
 for(const n of reg){
  if(!n||typeof n.id!=="string"||map.has(n.id)||!Array.isArray(n.dependencies)||new Set(n.dependencies).size!==n.dependencies.length)throw Error("INVALID_REGISTRY");
  map.set(n.id,n);
 }
 const marks=new Map(),order=[];
 function visit(id){
  if(!map.has(id))throw Error("UNKNOWN_FEATURE:"+id);
  if(marks.get(id)===1)throw Error("DEPENDENCY_CYCLE:"+id);
  if(marks.get(id)===2)return;
  marks.set(id,1);
  for(const d of map.get(id).dependencies)visit(d);
  marks.set(id,2);order.push(id);
 }
 // Validate the entire registry, including unrequested nodes.
 for(const id of map.keys())visit(id);
 marks.clear();order.length=0;
 for(const id of requests)visit(id);
 return order;
}
function copy(v){return JSON.parse(JSON.stringify(v))}
function projectSeries(aggregate,key,unit){
 return {kind:"scalar_series",points:aggregate.bars.map(b=>{
  const f=b.fields[key];
  return {start:b.start,end:b.end,segment_index:b.segment_index,elapsed:b.elapsed,coverage:b.coverage,value_scope:b.value_scope,row_indices:[...b.row_indices],quality:f.quality,value:f.value===null?null:typeof f.value==="string"?rationalValue(parseDecimal(f.value)):copy(f.value),reasons:[...new Set([...b.reasons,...f.reasons])],unit};
 })};
}
function runFeatures(packet,observationSchema,settings,requests){
 // Validate observations at the actual entry point, not just at the UI.
 const v=validate(packet,observationSchema);
 if(!v.ok)return {ok:false,errors:v.errors,warnings:v.warnings,results:[]};
 if(!settings||typeof settings.input_packet_ref!=="string"||!settings.input_packet_ref.trim())return {ok:false,errors:[{message:"INPUT_PACKET_REF_REQUIRED"}],warnings:v.warnings,results:[]};
 if(!Array.isArray(requests)||!requests.length)return {ok:false,errors:[{message:"INVALID_REQUEST"}],warnings:v.warnings,results:[]};
 let order;
 try{order=planFeatures(registry,requests)}catch(e){return {ok:false,errors:[{message:e.message}],warnings:v.warnings,results:[]}}
 const obs=packet.observations.find(x=>x.id===settings.observation_id&&["trades","order_book"].includes(x.kind));
 if(!obs)return {ok:false,errors:[{message:"TRADES_OR_BOOK_OBSERVATION_REQUIRED"}],warnings:v.warnings,results:[]};
 if(packet.dataset_kind==="mixed")return {ok:false,errors:[{message:"MIXED_DATASET"}],warnings:v.warnings,results:[]};
 if(order.some(id=>id.startsWith("book.")!==(obs.kind==="order_book")))return {ok:false,errors:[{message:"INCOMPATIBLE_OBSERVATION_CONTEXT"}],warnings:v.warnings,results:[]};
 const aggregate=order.includes("bar.ohlcv")?aggregateTicks(packet,settings):null;
 const ins=packet.instruments.find(x=>x.id===obs.instrument_id);
 const records=new Map(),params=copy(settings);
 params.mode=settings.mode??"exploratory";
 params.analysis_as_of=settings.analysis_as_of===undefined?packet.analysis_as_of:settings.analysis_as_of;
 const asOf=params.analysis_as_of;
 for(const [k,v] of Object.entries({sma_window:20,ema_window:20,atr_window:14,rsi_window:14,macd_fast:12,macd_slow:26,macd_signal:9,volume_window:20,channel_window:20,bollinger_k:"2"}))params[k]=settings[k]??v;
 const emaKey=n=>"ma.ema@"+String(n),explicitEma=requests.includes("ma.ema");
 if(order.includes("oscillator.macd")&&Number.isSafeInteger(params.macd_fast)&&Number.isSafeInteger(params.macd_slow)&&params.macd_fast>=1&&params.macd_slow<=500&&params.macd_fast<params.macd_slow){
  const keys=[...new Set([params.macd_fast,params.macd_slow].map(n=>n===params.ema_window&&explicitEma?"ma.ema":emaKey(n)))];
  if(!explicitEma)order=order.filter(id=>id!=="ma.ema");
  order.splice(order.indexOf("oscillator.macd"),0,...keys.filter(k=>k!=="ma.ema"));
 }
 params.series_scope=settings.series_scope??"covered_market_interval";
 params.momentum_window=settings.momentum_window??5;
 params.volatility_window=settings.volatility_window??20;
 params.book_depth=settings.book_depth??5;
 if(!["exploratory","point_in_time"].includes(params.mode)||!["covered_market_interval","observed_rows"].includes(params.series_scope)||params.mode==="point_in_time"&&params.series_scope==="observed_rows")return {ok:false,errors:[{message:"INVALID_SETTINGS"}],warnings:v.warnings,results:[]};
 if(asOf!==null&&(typeof asOf!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(asOf)||!Number.isFinite(Date.parse(asOf))))return {ok:false,errors:[{message:"INVALID_AS_OF"}],warnings:v.warnings,results:[]};
 const book=obs.kind==="order_book"?boardContext(obs,params,asOf):null;
 if(!ins?.currency||!ins?.quantity_unit||!ins?.venue)return {ok:false,errors:[{message:"UNKNOWN_UNIT"}],warnings:v.warnings,results:[]};
 const keys={"trade.count":"trade_count","trade.turnover":"turnover","trade.vwap":"vwap"};
 for(const instance of order){
  const id=instance.startsWith("ma.ema@")?"ma.ema":instance;
  const n=registry.find(x=>x.id===id),localParams=instance===id?params:{...params,ema_window:Number(instance.split("@")[1])};
  let dependencyKeys=n.dependencies;
  if(id==="oscillator.macd"){
   dependencyKeys=[params.macd_fast,params.macd_slow].map(n=>n===params.ema_window&&explicitEma?"ma.ema":emaKey(n));
   if(dependencyKeys.some(k=>!records.has(k)))dependencyKeys=n.dependencies.filter(k=>records.has(k));
  }
  const dependencies=dependencyKeys.map(x=>records.get(x));
  let value=null,quality="undefined",reasons=[],unit=null,scope="other",coverage="not_applicable";
  if(n.status!=="implemented"){reasons.push("NOT_IMPLEMENTED")}
  else if(id==="bar.ohlcv"){
   if(aggregate?.quality!=="defined"){quality="invalid";reasons=[...(aggregate?.reasons||["MISSING_INPUT"])]}
   else{quality="defined";value={kind:"bar_series",aggregation:copy(aggregate)};reasons=[...aggregate.reasons];scope="other";coverage="unknown"}
  }else if(dependencies.some(d=>d.quality!=="defined")){
   reasons=["DEPENDENCY_UNAVAILABLE",...dependencies.flatMap(d=>d.reasons)];
  }else if(Object.hasOwn(keys,id)){
   const a=dependencies[0].value.aggregation,k=keys[id];
   unit=k==="trade_count"?"trade":k==="turnover"?ins.currency:ins.currency+"/"+ins.quantity_unit;
   value=projectSeries(a,k,unit);quality="defined";scope="other";coverage="unknown";reasons=[...a.reasons];
  }else if(id.startsWith("book.")){
   const r=computeBook(id,book,params,ins,dependencies);value=r.value;unit=r.unit;reasons=r.reasons;quality=value===null?"undefined":"defined";scope="snapshot";coverage="not_applicable";
  }else if(["trade.rate","price.return.simple","price.return.log","price.momentum","price.true_range"].includes(id)){
   const r=computeBarFeature(id,aggregate,params);value=r.value;unit=r.unit;reasons=[...aggregate.reasons,...r.reasons];quality=value===null?"undefined":"defined";coverage="unknown";
  }else if(["volatility.realized","volatility.return_std"].includes(id)){
   const r=computeVolatility(id,dependencies[0].value,params);value=r.value;unit=r.unit;reasons=[...dependencies[0].reasons,...r.reasons];quality=value===null?"undefined":"defined";coverage="unknown";
  }else if(["volatility.atr","ma.sma","ma.ema","ma.deviation","band.bollinger","oscillator.rsi","oscillator.macd","volume.relative","price.channel"].includes(id)){
   const invalidMacd=id==="oscillator.macd"&&(!Number.isSafeInteger(params.macd_fast)||!Number.isSafeInteger(params.macd_slow)||params.macd_fast<1||params.macd_fast>=params.macd_slow||params.macd_slow>500||dependencies.length!==2);
   const r=invalidMacd?{value:null,unit:aggregate?.units?.price??null,reasons:["INVALID_WINDOW"]}:computeWindow(id,aggregate,localParams,dependencies);
   value=r.value;unit=r.unit;reasons=[...(aggregate?.reasons||[]),...r.reasons];quality=value===null?"undefined":"defined";coverage="unknown";
  }else reasons=["NOT_IMPLEMENTED"];
  const record={derived_version:"0.1",result_id:"result:"+instance,feature_id:id,definition_version:n.definition_version,implementation_version:n.status==="implemented"?"0.3.0":null,instrument_id:obs.instrument_id,input_packet_ref:settings.input_packet_ref,dataset_kind:packet.dataset_kind,source_observation_ids:[obs.id],source_ids:[...obs.source_ids],dependency_result_ids:dependencies.map(x=>x.result_id),parameters:copy(localParams),period_start:null,period_end:null,analysis_as_of:asOf,available_at:obs.available_at,quality,value,unit,value_scope:scope,coverage,reasons:[...new Set(reasons)],assumptions:obs.kind==="order_book"?["single_order_book_snapshot","confirmed_price_levels"]:["single_trades_observation","explicit_segments","unordered_within_second"],};
  if(aggregate?.quality==="defined"&&n.status==="implemented"&&aggregate.bars.length){record.period_start=aggregate.bars[0].start;record.period_end=aggregate.bars.at(-1).end}
  if(book?.ok){record.period_start=book.start;record.period_end=book.end;}
  records.set(instance,record);
 }
 return {ok:true,errors:[],warnings:v.warnings,results:[...records.values()]};
}
export {planFeatures,runFeatures};
