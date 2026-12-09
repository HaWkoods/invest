import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import * as I from "../docs/app/theory-integration.mjs";
import * as A from "../docs/app/arithmetic.mjs";
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),"utf8"));
function fixture(){
 const t=(i,sec=0)=>new Date(Date.parse("2026-12-09T09:00:00+09:00")+(60*i+sec)*1000).toISOString().replace(".000Z","Z");
 const o={id:"tr1",kind:"trades",instrument_id:"stock:test",source_ids:["src1"],market_time:{value:t(80),precision:"second",basis:"displayed",raw:"synthetic"},available_at:t(80,1),field_notes:[],data:{coverage:"full",trades:[]}};
 let seed=12345,x=0;o.data.trades=Array.from({length:80},(_,i)=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;x=Math.round(0.82*x+(seed%21-10));return {trade_time:t(i,10),price:String(1000+x),quantity:100,aggressor_side:"unknown",sequence_id:null}});
 const book={...o,id:"book1",kind:"order_book",data:{session_phase:"continuous",aggregation:"price_level",coverage:"partial",best_bid_confirmed:true,best_ask_confirmed:true,bids:[{price:"100",quantity:300}],asks:[{price:"102",quantity:100}]}};
 const packet={schema_version:"0.1",dataset_kind:"synthetic",analysis_as_of:t(80,2),instruments:[{id:"stock:test",code:"TEST",venue:"XTKS",currency:"JPY",quantity_unit:"share",lot_size:null}],sources:[{id:"src1",kind:"csv",label:"synthetic",captured_at:null,received_at:null,delay:"unknown"}],observations:[o,book]};
 const cfg={input_packet_ref:"synthetic:integration",observation_id:"tr1",mode:"point_in_time",series_scope:"covered_market_interval",analysis_as_of:t(80,2),interval_seconds:60,time_precision:"second",time_basis:"synthetic second-truncated",segments:[{start:t(0),end:t(80),basis:"synthetic"}],coverage_ranges:[{start:t(0),end:t(80),basis:"synthetic full"}],statistics_window:60,statistics_lag:3,statistics_train_count:39,ar1_diagnostic_max_abs_acf:"0.9",ou_train_count:40,ou_lag:3,ou_horizon_steps:1,ou_max_abs_residual_acf:"0.9"};
 const board={input_packet_ref:cfg.input_packet_ref,observation_id:"book1",mode:"point_in_time",analysis_as_of:cfg.analysis_as_of,max_book_age_seconds:10,book_depth:1};
 return {packet,cfg,board,t};
}
function suite(I,A,schemas,defs,assert,kind){
 const {packet,cfg,board,t}=fixture(),copy=x=>JSON.parse(JSON.stringify(x)),eq=(a,b)=>assert(JSON.stringify(a)===JSON.stringify(b),JSON.stringify(a)+" != "+JSON.stringify(b));
 let n=0,failed=[];const test=(name,f)=>{try{f();n++}catch(e){failed.push(name+": "+e.message)}};
 const bp={run_id:"board",settings:board,requests:["T-0006","T-0015","T-0016","T-0017"]},tp={run_id:"trade",settings:cfg,requests:["T-0009","T-0013"]};
 const go=(plans,req=[])=>I.runTheoryIntegration(packet,schemas,defs,plans,req),q=(run_id,knowledge_id,output_id,level="defined")=>({run_id,knowledge_id,output_id,level}),get=(r,id)=>r.runs[0].run.results.find(x=>x.knowledge_id===id);
 if(kind==="board"){
  const before=JSON.stringify(packet),r=go([bp]),req=[q("board","T-0006","weighted_midpoint")];
  test("graph all 35",()=>eq(I.graphCheck(defs),true));
  test("graph rejects missing candidate",()=>{const x=copy(defs);x.specifications.pop();let threw=false;try{I.graphCheck(x)}catch{threw=true}assert(threw)});
  test("actual board integration",()=>{assert(r.ok,JSON.stringify(r.errors));eq(r.report.identities[0].checks.map(x=>x.state),["pass","pass","pass"])});
  test("shared observation and source",()=>{eq(r.report.shared_evidence.shared_observations[0].id,"book1");eq(r.report.shared_evidence.shared_sources[0].id,"src1");eq(r.report.shared_evidence.independence,"not_established")});
  test("empty requirements hold",()=>eq(r.report.abstention.state,"hold"));
  test("explicit defined requirement",()=>eq(go([bp],req).report.abstention.state,"requirements_met"));
  test("unverified prediction holds",()=>eq(go([bp],[q("board","T-0006","weighted_midpoint","predictive_validated")]).report.abstention.state,"hold"));
  test("undefined OFI holds",()=>eq(go([bp],[q("board","T-0016","ofi")]).report.abstention.state,"hold"));
  test("missing result holds",()=>eq(go([bp],[q("board","T-0009","conditional_mean")]).report.abstention.state,"hold"));
  test("exact mismatch not vote",()=>{const x=copy(r.runs[0].run);x.results.find(y=>y.knowledge_id==="T-0015").conclusions[0].value=A.rationalValue(A.rational(0n));eq(I.identityChecks(x).find(y=>y.id==="best_depth_one_equivalence").state,"fail")});
  test("depth two not equivalent",()=>{const x=go([{...bp,settings:{...board,book_depth:2}}]);assert(x.ok);assert(!x.report.identities[0].checks.some(y=>y.id==="best_depth_one_equivalence"))});
  test("duplicate plans reject",()=>eq(go([bp,bp]).ok,false));
  test("different packet ref reject",()=>eq(go([bp,{...bp,run_id:"b2",settings:{...board,input_packet_ref:"other"}}]).ok,false));
  test("context mismatch hold",()=>{const x=go([bp,{...bp,run_id:"b2",settings:{...board,max_book_age_seconds:9}}],[...req,q("b2","T-0006","spread")]);assert(x.ok);eq(x.report.abstention.state,"hold");assert(x.report.abstention.checks.some(c=>c.reason==="JOINT_CONTEXT_NOT_ALIGNED"))});
  test("replay valid and tamper rejected",()=>{assert(I.validateIntegration(r,packet,schemas,defs,[bp]).ok);const x=copy(r);x.report.abstention.state="requirements_met";assert(!I.validateIntegration(x,packet,schemas,defs,[bp]).ok)});
  test("no mutation",()=>eq(JSON.stringify(packet),before));
 }
 if(kind==="trade"){
  const r=go([tp]),m=r.report?.model_comparisons[0];
  test("actual AR OU integration",()=>{assert(r.ok,JSON.stringify(r.errors));eq(get(r,"T-0009").applicability,"candidate");eq(get(r,"T-0013").applicability,"candidate")});
  test("common price target",()=>{eq(m.loss.state,"diagnostic_only");eq(m.loss.loss.target,"next_bar_close");eq(m.loss.loss.loss_unit,"(JPY/share)^2");eq(m.loss.loss.labels.length,21);eq(m.loss.loss.train_end,t(59));eq(m.loss.loss.labels[0].origin,t(59));eq(m.loss.loss.labels.at(-1).target,t(80));eq(m.loss.comparison,null);eq(m.loss.predictive_validation,"not_evaluated")});
  test("paired loss identity",()=>{const l=m.loss.loss;eq(A.compare(A.fromRationalValue(l.ar1_minus_ou),A.sub(A.fromRationalValue(l.ar1),A.fromRationalValue(l.ou))),0);assert([l.ar1,l.ou,l.last_price_baseline].every(v=>A.fromRationalValue(v).n>=0n))});
  test("one step contrast",()=>{assert(["same_estimate","different_same_direction","different_direction"].includes(m.forecast_contrast.state));eq(m.forecast_contrast.horizon_seconds,60);eq(m.forecast_contrast.logical_contradiction,false)});
  test("unequal training boundaries held",()=>{const x=go([{...tp,settings:{...cfg,ou_train_count:41}}]);assert(x.ok,JSON.stringify(x.errors));eq(x.report.model_comparisons[0].loss.reason,"TRAIN_OR_HOLDOUT_CONTEXT_MISMATCH")});
  test("unequal forecast horizon not compared",()=>{const x=go([{...tp,settings:{...cfg,ou_horizon_steps:2}}]);assert(x.ok);eq(x.report.model_comparisons[0].forecast_contrast.state,"not_comparable");eq(x.report.model_comparisons[0].loss.state,"diagnostic_only")});
  test("model gate missing blocks comparison",()=>{const x=go([{...tp,settings:{...cfg,ou_max_abs_residual_acf:undefined}}]);assert(x.ok);eq(x.report.model_comparisons[0].loss.state,"unknown")});
  test("forecast not predictive validation",()=>eq(go([tp],[q("trade","T-0013","conditional_forecast","predictive_validated")]).report.abstention.state,"hold"));
 }
 return {n,failed};
}
const schemas={observation:read("../docs/app/market-observation.schema.json"),derived:read("../docs/app/derived-feature.schema.json"),theory:read("../docs/app/theory-result.schema.json")},defs=read("../docs/app/theory-definitions.json");
for(const kind of ["board","trade"]){const r=suite(I,A,schemas,defs,assert.ok,kind);console.log(kind,r);assert.equal(r.failed.length,0)}
