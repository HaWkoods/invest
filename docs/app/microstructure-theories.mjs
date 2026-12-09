import {rational,parseDecimal,rationalValue,add,sub,mul,div,compare,mean,sum} from "./arithmetic.mjs";
const z=rational(0n),two=rational(2n),rv=rationalValue,integer=(n,l,u)=>Number.isSafeInteger(n)&&n>=l&&n<=u;
const bad=(reason,state="unknown",evidence=null)=>({state,reason,evidence});
const time=s=>typeof s==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(s)?Date.parse(s):NaN;
const jstDay=t=>new Date(t+32400000).toISOString().slice(0,10);
const square=x=>mul(x,x);
function snapshot(o,cfg,history=false){
 if(o?.kind!=="order_book")return bad("ORDER_BOOK_REQUIRED");
 const d=o.data,mt=o.market_time,t=time(mt.value),tau=time(cfg.analysis_as_of),avail=time(o.available_at);
 const span=mt.precision==="second"?1000:mt.precision==="minute"?60000:0;
 const age=cfg.max_book_age_seconds;
 if(!Number.isFinite(t)||!Number.isFinite(tau)||!span||mt.basis==="unknown")return bad("BOOK_TIME_REQUIRED");
 if(t+span>tau||Number.isFinite(avail)&&avail>tau)return bad("BOOK_UNAVAILABLE_AS_OF","fail");
 if((history||cfg.mode==="point_in_time")&&!Number.isFinite(avail))return bad("BOOK_AVAILABILITY_UNKNOWN");
 if(!history){if(!integer(age,0,86400))return bad("BOOK_AGE_REQUIRED",age==null?"unknown":"fail");if(tau-t>age*1000)return bad("STALE_BOOK","fail")}
 const notes=o.field_notes??[],flag=p=>notes.some(n=>(p===n.path||p.startsWith(n.path+"/"))&&!["transcribed","user_corrected"].includes(n.status));
 if(d.session_phase!=="continuous"||d.aggregation!=="price_level"||d.best_bid_confirmed!==true||d.best_ask_confirmed!==true||["/session_phase","/aggregation","/best_bid_confirmed","/best_ask_confirmed"].some(flag))return bad("NORMAL_CONFIRMED_BOOK_REQUIRED");
 function level(side){const l=d[side]?.[0],p="/"+side+"/0";if(!l||flag(p+"/price")||flag(p+"/quantity")||!integer(l.quantity,1,Number.MAX_SAFE_INTEGER))throw Error();const x=parseDecimal(l.price);if(x.n<=0n)throw Error();return {p:x,q:rational(BigInt(l.quantity))}}
 let b,a;try{b=level("bids");a=level("asks")}catch{return bad("BEST_LEVEL_MISSING")}
 if(compare(a.p,b.p)<=0)return bad("LOCKED_OR_CROSSED_BOOK","fail");
 const m=div(add(a.p,b.p),two),s=sub(a.p,b.p),I=div(sub(b.q,a.q),add(b.q,a.q)),w=div(add(mul(a.p,b.q),mul(b.p,a.q)),add(b.q,a.q));
 return {state:"pass",reason:"STATIC_BOOK_IDENTITIES",t,b,a,m,s,I,w,evidence:{kind:"snapshot_microstructure_v1",observation_id:o.id,market_time:mt.value,midpoint:rv(m),spread:rv(s),best_imbalance:rv(I),weighted_midpoint:rv(w),weighted_displacement:rv(sub(w,m))}};
}
// A pair contribution is always a function of two states, not proof that every event was captured.
function ofiIncrement(prev,next){
 const cb=compare(next.b.p,prev.b.p),ca=compare(next.a.p,prev.a.p);
 return add(sub(cb>=0?next.b.q:z,cb<=0?prev.b.q:z),sub(ca>=0?prev.a.q:z,ca<=0?next.a.q:z));
}
function history(packet,obs,cfg){
 const ids=cfg.book_history_ids,kind=cfg.book_history_kind;
 if(ids===undefined)return bad("ORDERED_BOOK_HISTORY_REQUIRED");
 if(!Array.isArray(ids)||!integer(ids.length,2,1001)||ids.some(x=>typeof x!=="string")||new Set(ids).size!==ids.length||ids.at(-1)!==obs.id)return bad("INVALID_HISTORY_IDS","fail");
 if(!["sampled_snapshots","declared_all_best_updates"].includes(kind))return bad("HISTORY_KIND_REQUIRED",kind==null?"unknown":"fail");
 if(cfg.mode!=="point_in_time")return bad("HISTORY_POINT_IN_TIME_REQUIRED");
 const start=time(cfg.book_history_segment_start),end=time(cfg.book_history_segment_end),tau=time(cfg.analysis_as_of);
 if(![start,end,tau].every(Number.isFinite))return bad("EXPLICIT_HISTORY_SEGMENT_REQUIRED");
 if(start>=end||end-start>6*3600000||end>tau||jstDay(start)!==jstDay(end-1000))return bad("INVALID_HISTORY_SEGMENT","fail");
 if(kind==="declared_all_best_updates"&&(typeof cfg.book_history_basis!=="string"||!cfg.book_history_basis.trim()))return bad("EXPLICIT_COMPLETENESS_BASIS_REQUIRED");
 const map=new Map(packet.observations.map(o=>[o.id,o])),rows=[];
 for(const id of ids){
  const o=map.get(id);if(!o||o.kind!=="order_book"||o.instrument_id!==obs.instrument_id)return bad("HISTORY_CONTEXT_MISMATCH","fail");
  if(o.market_time.precision!=="second")return bad("SECOND_PRECISION_HISTORY_REQUIRED");
  const x=snapshot(o,cfg,true);if(x.state!=="pass")return bad(x.reason,x.state);
  if(x.t%1000!==0)return bad("WHOLE_SECOND_HISTORY_REQUIRED");
  if(x.t<start||x.t+1000>end)return bad("HISTORY_OUTSIDE_SEGMENT","fail");
  if(rows.length&&x.t<rows.at(-1).t+1000)return bad(x.t===rows.at(-1).t?"SAME_SECOND_ORDER_UNKNOWN":"HISTORY_ORDER_INVALID",x.t===rows.at(-1).t?"unknown":"fail");
  rows.push(x);
 }
 const latest=snapshot(obs,cfg);if(latest.state!=="pass")return bad(latest.reason,latest.state);
 const increments=rows.slice(1).map((x,i)=>ofiIncrement(rows[i],x)),dt=rows[1].t-rows[0].t,regular=rows.every((x,i)=>i===0||x.t-rows[i-1].t===dt);
 return {state:"pass",reason:"ORDERED_SNAPSHOT_TRANSITIONS",rows,increments,evidence:{kind:"book_history_v1",observation_ids:ids.slice(),history_kind:kind,completeness:"not_independently_verified",completeness_basis:kind==="declared_all_best_updates"?cfg.book_history_basis:null,segment_start:cfg.book_history_segment_start,segment_end:cfg.book_history_segment_end,first_time:rows[0].evidence.market_time,last_time:rows.at(-1).evidence.market_time,regular_step_seconds:regular?dt/1000:null,transition_contributions:increments.map(x=>rv(x)),observed_transition_sum:rv(sum(increments)),event_ofi_certified:null}};
}
function impact(h,cfg){
 const k=cfg.impact_batch_transitions,split=cfg.impact_train_batches;
 if(k==null||split==null)return bad("EXPLICIT_IMPACT_DESIGN_REQUIRED");
 if(!integer(k,1,100)||!integer(split,3,1000))return bad("INVALID_IMPACT_DESIGN","fail");
 const count=Math.floor(h.increments.length/k);
 if(count<split+2)return bad("INSUFFICIENT_IMPACT_BATCHES");
 const rows=Array.from({length:count},(_,j)=>{const i=j*k;return {start:h.rows[i].evidence.market_time,end:h.rows[i+k].evidence.market_time,x:sum(h.increments.slice(i,i+k)),y:sub(h.rows[i+k].m,h.rows[i].m)}});
 const train=rows.slice(0,split),hold=rows.slice(split),mx=mean(train.map(x=>x.x)),my=mean(train.map(x=>x.y)),ss=sum(train.map(x=>square(sub(x.x,mx))));
 if(ss.n===0n)return bad("SINGULAR_IMPACT_DESIGN");
 const beta=div(sum(train.map(x=>mul(sub(x.x,mx),sub(x.y,my)))),ss),alpha=sub(my,mul(beta,mx)),res=x=>sub(x.y,add(alpha,mul(beta,x.x)));
 return {state:"pass",reason:"CONTEMPORANEOUS_ASSOCIATION_ONLY",evidence:{kind:"impact_ols_v1",batch_transitions:k,train_batches:split,holdout_batches:hold.length,unused_tail_transitions:h.increments.length-count*k,train_end:train.at(-1).end,alpha:rv(alpha),beta:rv(beta),residual_variance:rv(div(sum(train.map(x=>square(res(x)))),rational(BigInt(split-2)))),holdout_mse:rv(mean(hold.map(x=>square(res(x))))),constant_baseline_mse:rv(mean(hold.map(x=>square(sub(x.y,my))))),batches:rows.map(x=>({start:x.start,end:x.end,flow:rv(x.x),midpoint_change:rv(x.y)})),validation:"not_evaluated",causal:false}};
}
function conditionalMidpoint(h,cfg){
 const step=cfg.midpoint_horizon_steps,split=cfg.midpoint_train_snapshots,min=cfg.midpoint_min_state_count;
 if(step==null||split==null||min==null)return bad("EXPLICIT_MIDPOINT_DESIGN_REQUIRED");
 if(!integer(step,1,30)||!integer(split,3,h.rows.length-1)||!integer(min,1,1000))return bad("INVALID_MIDPOINT_DESIGN","fail");
 if(h.evidence.regular_step_seconds===null)return bad("REGULAR_SNAPSHOT_GRID_REQUIRED");
 if(split<=step||h.rows.length-split<=step)return bad("INSUFFICIENT_MIDPOINT_HISTORY");
 const state=x=>x.I.n<0n?"negative":x.I.n>0n?"positive":"zero",rows=h.rows;
 const stats={negative:[],zero:[],positive:[]};
 // Training labels end before split, holdout origins begin at split; crossing pairs omitted.
 for(let i=0;i+step<split;i++)stats[state(rows[i])].push(sub(rows[i+step].m,rows[i].m));
 const estimates=Object.fromEntries(Object.entries(stats).map(([k,a])=>[k,a.length>=min?mean(a):null]));
 const errors=[],base=[];let skipped=0;
 for(let i=split;i+step<rows.length;i++){const y=sub(rows[i+step].m,rows[i].m),v=estimates[state(rows[i])];if(!v){skipped++;continue}errors.push(square(sub(y,v)));base.push(square(y))}
 const current=estimates[state(rows.at(-1))];
 return {state:"pass",reason:"UNCALIBRATED_CONDITIONAL_MEAN",evidence:{kind:"conditional_midpoint_v1",horizon_steps:step,horizon_seconds:step*h.evidence.regular_step_seconds,train_end:rows[split-1].evidence.market_time,holdout_start:rows[split].evidence.market_time,states:Object.fromEntries(Object.entries(stats).map(([k,a])=>[k,{count:a.length,mean_change:estimates[k]?rv(estimates[k]):null}])),holdout_count:errors.length,holdout_skipped:skipped,holdout_mse:errors.length?rv(mean(errors)):null,zero_change_baseline_mse:base.length?rv(mean(base)):null,current_state:state(rows.at(-1)),conditional_midpoint_estimate:current?rv(add(rows.at(-1).m,current)):null,calibration:"not_evaluated"}};
}
function microstructureReport(id,packet,obs,cfg){
 if(id==="T-0031")return bad("QUEUE_POSITION_ORDER_ID_AND_FILL_LABELS_REQUIRED");
 const s=snapshot(obs,cfg);if(s.state!=="pass")return s;
 if(id==="T-0006")return {state:"pass",reason:s.reason,evidence:{snapshot:s.evidence,observation_ids:[obs.id]}};
 const h=history(packet,obs,cfg);
 if(h.state!=="pass")return {state:h.state,reason:h.reason,evidence:{snapshot:s.evidence,history:null,model:null,observation_ids:[obs.id]}};
 let m=null;
 if(id==="T-0007")m=impact(h,cfg);
 if(id==="T-0017")m=conditionalMidpoint(h,cfg);
 return {state:m?.state==="fail"?"fail":"pass",reason:m?.reason??h.reason,evidence:{snapshot:s.evidence,history:h.evidence,model:m,observation_ids:h.evidence.observation_ids}};
}
export {snapshot,ofiIncrement,history,impact,conditionalMidpoint,microstructureReport};
