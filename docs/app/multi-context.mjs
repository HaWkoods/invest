// Sequential independent analyses; no cross-context pooling or voting.
import {snapshotStatus} from "./strategy-export.mjs?v=0391";
const widths=[60,300,900],bookRequests=["book.spread","book.midpoint","book.relative_spread","book.imbalance","book.depth_imbalance","book.weighted_midpoint"];
const MAX_CHARS=2000000;
function supplementaryPlans(packet,settings){
 const selected=packet.observations.find(o=>o.id===settings.observation_id);
 if(selected?.kind!=="trades")return [];
 const plans=widths.filter(w=>w!==settings.interval_seconds).map(w=>({context_id:"trades-"+w,kind:"trades",settings:{...settings,interval_seconds:w},state:"planned"}));
 const tau=Date.parse(settings.analysis_as_of),maxAge=30;
 const books=packet.observations.filter(o=>o.kind==="order_book"&&o.instrument_id===selected.instrument_id);
 const eligible=books.filter(o=>snapshotStatus(o,tau,settings.mode)==="past_snapshot_not_synchronized").sort((a,b)=>Date.parse(b.market_time.value)-Date.parse(a.market_time.value));
 const newest=eligible[0],t=Date.parse(newest?.market_time.value);
 const base={context_id:"book",kind:"order_book",settings:null,state:"skipped"};
 if(!newest)plans.push({...base,reason:books.length?"NO_TIME_ELIGIBLE_BOOK":"NO_SAME_INSTRUMENT_BOOK"});
 else if(eligible.filter(o=>Date.parse(o.market_time.value)===t).length!==1)plans.push({...base,reason:"TIED_LATEST_BOOK_NO_AUTOMATIC_SELECTION"});
 else if(tau-t>maxAge*1000)plans.push({...base,reason:"LATEST_BOOK_OLDER_THAN_30_SECONDS",observation_id:newest.id,age_seconds:(tau-t)/1000});
 else plans.push({context_id:"book",kind:"order_book",state:"planned",settings:{observation_id:newest.id,mode:settings.mode,analysis_as_of:settings.analysis_as_of,book_depth:5,max_book_age_seconds:maxAge}});
 return plans;
}
async function analyzeContexts(data,analyzeOne,progress=()=>{}){
 const primary=await analyzeOne(data);
 if(!primary.ok||data.multi_context!==true)return primary;
 const plans=supplementaryPlans(data.packet,primary.settings);
 if(!plans.length)return primary;
 const entries=[],shares=[];
 // Supplemental contexts deliberately use defaults for theory options, not the primary's model fit design.
 for(const p of plans){
  if(p.state!=="planned"){
   entries.push(p);shares.push(p);continue;
  }
  progress({completed:entries.length,total:plans.length,context_id:p.context_id});
  let r;
  try{
   r=await analyzeOne({...data,settings:p.settings,requests:p.kind==="order_book"?bookRequests:data.requests,theory:{enabled:!!data.theory?.enabled,options_text:""},multi_context:false});
  }catch(e){r={ok:false,errors:[{message:e.message}]}}
  const meta={context_id:p.context_id,kind:p.kind,observation_id:p.settings.observation_id,interval_seconds:p.settings.interval_seconds??null,analysis_as_of:p.settings.analysis_as_of,options_policy:"supplemental_default_theory_options",state:r.ok?"computed":"failed"};
  entries.push({...meta,result:r});
  if(r.ok&&r.strategy_export)shares.push({...meta,analysis:r.strategy_export});
  else shares.push({...meta,state:r.ok?"projection_failed":"failed",errors:r.errors??[{message:r.strategy_export_error??"NO_SHARE"}]});
 }
 primary.additional_contexts=entries;
 if(primary.strategy_export){
  const joint={...primary.strategy_export,strategy_analysis_version:"0.2",additional_contexts:shares,context_policy:{primary:"root",cross_context_synchronization:"not_established",shared_trade_observation:"not_independent_evidence",supplemental_theory_options:"defaults_only",board_selection:"unique_latest_eligible_within_30_seconds",partial_failures:"explicit"}};
  if(JSON.stringify(joint).length<=MAX_CHARS)primary.strategy_export=joint;
  else{
   primary.strategy_export=null;
   primary.strategy_export_error="MULTI_CONTEXT_SHARE_SIZE_LIMIT";
  }
 }
 return primary;
}
export {supplementaryPlans,analyzeContexts};
