import {summarizeQuote} from "./quote-summary.mjs";
// A read-only, intentionally lossy projection of validated analysis. Never a new market observation.
const VERSION="0.1",BAR_LIMIT=30,POINT_LIMIT=5,LEVEL_LIMIT=20,ARRAY_LIMIT=20,CHAR_LIMIT=500000;
const omittedKeys=new Set(["row_indices","row_ranges","bar_starts","return_series","path","batches","standardized_holdout_residuals","labels","bound_feature_parameters","raw","note","basis","time_basis","book_history_basis","completeness_basis"]);
const pick=(x,keys)=>Object.fromEntries(keys.filter(k=>x&&Object.hasOwn(x,k)).map(k=>[k,x[k]]));
const uniq=x=>[...new Set(x)];
const instant=s=>typeof s==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(s)?Date.parse(s):NaN;
const day=t=>new Date(t+32400000).toISOString().slice(0,10);
function compact(v){
 if(v===null||typeof v==="boolean"||typeof v==="number")return v;
 if(typeof v==="string")return v.length<=400?v:{omitted_text_length:v.length};
 if(Array.isArray(v))return v.length<=ARRAY_LIMIT?v.map(compact):{omitted_middle:true,total_count:v.length,first:v.slice(0,3).map(compact),last:v.slice(-3).map(compact)};
 if(!v||typeof v!=="object")return null;
 if(typeof v.decimal==="string"&&typeof v.numerator==="string"&&typeof v.denominator==="string"){
  if(v.numerator.length<=120&&v.denominator.length<=120)return {...pick(v,["decimal","numerator","denominator","rounding","decimal_places"]),representation:"exact_rational"};
  return {...pick(v,["rounding","decimal_places"]),decimal:compact(v.decimal),representation:"rounded_decimal_projection",exact_fraction_omitted:true};
 }
 const entries=Object.entries(v),lost=entries.filter(([k])=>omittedKeys.has(k));
 const out=Object.fromEntries(entries.filter(([k])=>!omittedKeys.has(k)).map(([k,x])=>[k,compact(x)]));
 if(lost.length)out.omitted_detail_keys=lost.map(([k])=>k);
 return out;
}
const reasons=(...xs)=>uniq(xs.flatMap(x=>Array.isArray(x)?x:[]));
const field=f=>({quality:f?.quality??"undefined",value:compact(f?.value??null),reasons:reasons(f?.reasons)});
function slot(p){
 return {...pick(p,["start","end","segment_index","elapsed","coverage","value_scope","unit"]),...field(p)};
}
function bar(b){
 return {...pick(b,["start","end","segment_index","elapsed","coverage","value_scope"]),reasons:reasons(b.reasons),fields:Object.fromEntries(Object.entries(b.fields??{}).map(([k,v])=>[k,field(v)]))};
}
function elapsedSlots(points,tau){
 return points.filter(p=>p.elapsed==="ended"&&Number.isFinite(instant(p.end))&&instant(p.end)<=tau||p.elapsed==="ongoing"&&Number.isFinite(instant(p.start))&&instant(p.start)<=tau);
}
function feature(f,tau){
 const head=pick(f,["result_id","feature_id","definition_version","implementation_version","quality","unit","value_scope","analysis_as_of","period_start","period_end","available_at","source_observation_ids","source_ids","reasons"]);
 const points=f.value?.points;
 if(Array.isArray(points)){
  const ps=elapsedSlots(points,tau),last=ps.at(-1);
  return {...head,latest:last?slot(last):null,recent_slots:ps.slice(-POINT_LIMIT).map(slot),eligible_slot_count:ps.length,omitted_slot_count:Math.max(0,ps.length-POINT_LIMIT),value:null,representation:"recent_slots_only_no_stale_fallback"};
 }
 return {...head,value:compact(f.value??null)};
}
function settingsProjection(s){
 const keys=["observation_id","mode","analysis_as_of","series_scope","selected_jst_day","workflow","interval_seconds","time_precision","segments","coverage_ranges","sma_window","ema_window","rsi_window","atr_window","macd_fast","macd_slow","macd_signal","volume_window","channel_window","momentum_window","volatility_window","bollinger_k","book_depth","max_book_age_seconds","range_start","range_end","profile_bin_width","rsi_lower","rsi_upper","statistics_window","statistics_lag","statistics_train_count","ar1_diagnostic_max_abs_acf","cusum_reference_multiplier","cusum_threshold_multiplier","ou_train_count","ou_lag","ou_horizon_steps","ou_max_abs_residual_acf","bayes_alpha","bayes_beta","exit_lower","exit_upper","exit_steps","exit_paths","exit_seed","book_history_kind","book_history_segment_start","book_history_segment_end","impact_batch_transitions","impact_train_batches","midpoint_horizon_steps","midpoint_train_snapshots","midpoint_min_state_count","target_end"];
 return compact(pick(s,keys));
}
function theoryProjection(x){
 const s=x.settings??{};
 return {...pick(x,["result_id","knowledge_id","variant","definition_version","implementation_version","instrument_id","dataset_kind","mode","analysis_as_of","source_observation_ids","feature_result_ids","data_status","model_status","applicability","predictive_validation","strategy_validation"]),
  target_start:s.target_start??null,target_end:s.target_end??null,
  checks:(x.checks??[]).map(c=>compact(pick(c,["check_id","predicate","axis","state","reason","evidence_refs"]))),
  conclusions:(x.conclusions??[]).map(c=>compact(pick(c,["output_id","claim_kind","quality","value","unit","scope","reason","evidence_refs"]))),
  diagnostics:compact(pick(s,["technical_evidence","statistical_evidence","stochastic_evidence","microstructure_evidence"])),
  limitations:compact(x.limitations??[])};
}
function theoryBlock(integration){
 if(!integration)return {state:"disabled"};
 if(!integration.ok)return {state:"failed",errors:compact((integration.errors??[]).map(x=>pick(x,["message","path"])))};
 const r=integration.report,violations=r.identities.flatMap(x=>x.checks.filter(c=>c.state==="fail"));
 return {state:"computed",definitions_version:integration.definitions_version??null,identity_violation:violations.length>0,
  runs:integration.runs.map(({run_id,run})=>({run_id,settings:settingsProjection(run.settings),results:run.results.map(theoryProjection)})),
  integration:compact(pick(r,["identities","shared_evidence","model_comparisons","abstention","limitations"]))};
}
function snapshotStatus(o,tau,mode){
 const t=instant(o.market_time.value),a=instant(o.available_at),span=o.market_time.precision==="second"?1000:o.market_time.precision==="minute"?60000:0;
 if(!Number.isFinite(tau))return "analysis_time_unknown";
 if(Number.isFinite(a)&&a>tau)return "available_after_cutoff";
 if(Number.isFinite(t)&&t>tau)return "market_after_cutoff";
 if(!Number.isFinite(t)||!span||o.market_time.basis==="unknown")return "market_time_unknown";
 if(t+span>tau)return "display_interval_not_ended";
 if(mode==="point_in_time"&&!Number.isFinite(a))return "availability_unknown";
 if(o.kind==="quote"&&o.data.period_end!=null){
  const e=instant(o.data.period_end);
  if(!Number.isFinite(e)||e>tau)return "quote_period_end_not_verified_before_cutoff";
 }
 return "past_snapshot_not_synchronized";
}
function metadata(o){
 return {id:o.id,kind:o.kind,instrument_id:o.instrument_id,source_ids:o.source_ids,market_time:pick(o.market_time,["value","precision","basis"]),available_at:o.available_at};
}
function snapshot(o,tau,mode){
 const status=snapshotStatus(o,tau,mode),usable=status==="past_snapshot_not_synchronized";
 const t=instant(o.market_time.value);
 const out={...metadata(o),time_status:status,age_seconds:usable?(tau-t)/1000:null,availability_confirmed:usable&&Number.isFinite(instant(o.available_at)),data:null,field_notes:[]};
 if(!usable)return out;
 if(o.kind==="quote"){
  out.data=pick(o.data,["last_price","previous_close","open","high","low","volume","turnover","vwap","period_start","period_end"]);
 }else{
  out.data=pick(o.data,["session_phase","aggregation","coverage","best_bid_confirmed","best_ask_confirmed","over_quantity","under_quantity"]);
  for(const k of ["bids","asks"]){const a=o.data[k];out.data[k]=Array.isArray(a)?a.slice(0,LEVEL_LIMIT).map(x=>pick(x,["price","quantity","order_count"])):null;out[k+"_total_levels"]=Array.isArray(a)?a.length:null;}
 }
 const included=(p)=>{if(o.kind==="quote")return !p||Object.keys(out.data).some(k=>p==="/"+k||p.startsWith("/"+k+"/"));const m=/^\/(bids|asks)\/(\d+)(?:\/|$)/.exec(p);return !m||Number(m[2])<LEVEL_LIMIT};
 const notes=(o.field_notes??[]).filter(n=>included(n.path));
 out.field_notes=notes.slice(0,100).map(n=>pick(n,["path","status","lower","upper"]));out.field_notes_omitted=Math.max(0,notes.length-100);
 return out;
}
function createStrategyExport(packet,run){
 if(packet?.sources?.some(source=>source.kind==="api"))throw Error("API_SOURCE_EXPORT_DISABLED");
 if(!run?.ok||!run.input_packet_ref||run.settings?.input_packet_ref!==run.input_packet_ref)throw Error("SHARE_REQUIRES_COMPLETED_ANALYSIS");
 const s=run.settings,o=packet.observations.find(x=>x.id===s.observation_id);
 if(!o||!["trades","order_book"].includes(o.kind))throw Error("SHARE_OBSERVATION_REQUIRED");
 const ins=packet.instruments.find(i=>i.id===o.instrument_id),tau=instant(s.analysis_as_of);
 const integration=run.theory_integration,all=run.results??[],theoryFeatures=integration?.ok?integration.runs.flatMap(x=>x.run.feature_results??[]):[];
 // Prefer the original indicator run. Do not combine same IDs computed with different settings.
 const af=all.find(f=>f.feature_id==="bar.ohlcv")??theoryFeatures.find(f=>f.feature_id==="bar.ohlcv");
 const ag=af?.value?.aggregation,bs=ag?.bars??[],eligible=elapsedSlots(bs,tau);
 const selectedDay=s.selected_jst_day??(eligible.length?day(instant(eligible.at(-1).start)):null);
 const chosenSources=new Set(o.source_ids);
 const supplementary=[],excluded={future_or_unavailable:0,unknown_or_ineligible:0,older_eligible:0,other_kinds:0};
 for(const kind of ["quote","order_book"]){
  const pool=packet.observations.filter(x=>x.instrument_id===o.instrument_id&&x.id!==o.id&&x.kind===kind);
  const eligible=pool.map(x=>snapshot(x,tau,s.mode)).filter(x=>{if(x.data!==null)return true;if(/after_cutoff|not_ended/.test(x.time_status))excluded.future_or_unavailable++;else excluded.unknown_or_ineligible++;return false});
  eligible.sort((a,b)=>instant(b.market_time.value)-instant(a.market_time.value));
  // Equal-time records stay separate; never merge or average them.
  const newest=eligible[0]?instant(eligible[0].market_time.value):NaN;
  const chosen=eligible.filter(x=>instant(x.market_time.value)===newest).slice(0,3);
  excluded.older_eligible+=eligible.length-chosen.length;
  for(const x of chosen){supplementary.push(x);x.source_ids.forEach(id=>chosenSources.add(id))}
 }
 excluded.other_kinds=packet.observations.filter(x=>x.instrument_id===o.instrument_id&&x.id!==o.id&&!["quote","order_book"].includes(x.kind)).length;
 const selected=o.kind==="order_book"?snapshot(o,tau,s.mode):{...metadata(o),coverage:o.data.coverage,raw_trade_rows_omitted:true};
 let quote=null,quote_reason=null;
 if(o.kind==="trades"){
  if(!selectedDay||!Number.isFinite(tau)||tau%1000!==0||s.time_precision!=="second")quote_reason="DAY_OR_WHOLE_SECOND_CUTOFF_UNAVAILABLE";
  else if(s.mode==="point_in_time"&&(!Number.isFinite(instant(o.available_at))||instant(o.available_at)>tau))quote_reason="TRADE_AVAILABILITY_UNCONFIRMED";
  else try{const q=summarizeQuote(o,selectedDay,s.analysis_as_of);quote=compact(q);quote.retained_row_count=q.row_indices.length;let first=Infinity,last=-Infinity;for(const i of q.row_indices){const t=instant(o.data.trades[i].trade_time);if(Number.isFinite(t)){first=Math.min(first,t);last=Math.max(last,t)}}quote.first_display_time=Number.isFinite(first)?new Date(first).toISOString():null;quote.last_display_time=Number.isFinite(last)?new Date(last).toISOString():null;quote_reason=null}catch{quote_reason="QUOTE_SUMMARY_UNAVAILABLE"}
 }
 const theory=theoryBlock(integration);
 if(integration?.ok)for(const rr of integration.runs)for(const r of rr.run.results)for(const id of r.source_observation_ids??[]){const ref=packet.observations.find(x=>x.id===id);if(ref)ref.source_ids.forEach(x=>chosenSources.add(x))}
 const result={strategy_analysis_version:VERSION,kind:"strategy_analysis_input",input_packet_ref:run.input_packet_ref,dataset_kind:packet.dataset_kind,
  instrument:pick(ins,["id","code","venue","currency","quantity_unit","lot_size"]),analysis:settingsProjection(s),
  selected_observation:selected,sources:packet.sources.filter(x=>chosenSources.has(x.id)).map(x=>pick(x,["id","kind","captured_at","received_at","delay"])),
  market:{observed_day_quote:quote,quote_unavailable_reason:quote_reason,bar_context:af?{feature_result_id:af.result_id,quality:af.quality,reasons:af.reasons,eligible_slot_count:eligible.length,omitted_slot_count:Math.max(0,eligible.length-BAR_LIMIT),recent_slots:eligible.slice(-BAR_LIMIT).map(bar)}:null,supplementary_snapshots:supplementary,excluded_observations:excluded,synchronization:"not_established"},
  features:all.filter(f=>f.feature_id!=="bar.ohlcv").map(f=>feature(f,tau)),theory,
  warnings:{count:(run.warnings??[]).length,first:(run.warnings??[]).slice(0,20).map(w=>compact(pick(w,["path","message"])))},
  projection:{bar_limit:BAR_LIMIT,indicator_slot_limit:POINT_LIMIT,board_level_limit:LEVEL_LIMIT,array_preview_limit:ARRAY_LIMIT,raw_trade_rows:false,source_labels_and_raw_notes:false,full_diagnostics_in_local_bundle:true,detail_references_resolve_in_full_bundle:true},
  limitations:["Analysis is at the declared historical cutoff, not a live quote. Observed rows are not certified market coverage.","Do not treat separate snapshots as synchronized; supplementary data has not been analyzed by the selected theory run. Inspect timestamps, age, notes and availability. If field notes were omitted, the snapshot is incomplete; do not infer certainty.","Unknown or future supplementary timestamps are excluded. Independent daily bars, other instruments and financial data are not included.","Exact fractions may be omitted; rounded decimal projections must not be used as exact threshold evidence. Missing results are not zero; recent slots do not backfill missing latest values.","Model applicability, predictive validation, and profitability are separate. Diagnostic estimates are not verified probabilities. Identity violations block use of theory conclusions.","No positions, order instructions, fees, risk budget, or execution constraints are inferred. Strategy hypotheses require user constraints and independent validation."]};
 const serialized=JSON.stringify(result);if(serialized.length>CHAR_LIMIT)throw Error("SHARE_SIZE_LIMIT_USE_FULL_BUNDLE");
 return result;
}
export {createStrategyExport,compact,snapshotStatus};
