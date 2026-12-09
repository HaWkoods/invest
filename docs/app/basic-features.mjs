import {rational,parseDecimal,rationalValue,fromRationalValue,add,sub,mul,div,compare,abs,sum} from "./arithmetic.mjs";
import {logRatio,dispersion} from "./approximate.mjs";
// Strict by default: only completed, equally spaced, fully covered bars.
// Explicit exploratory observed_rows mode describes the recorded sample, not the market.
const unique=xs=>[...new Set(xs)];
const R=x=>parseDecimal(x);
const one=rational(1n);
function point(b,unit,value,reasons,scope,rows){
 return {start:b.start,end:b.end,segment_index:b.segment_index,elapsed:b.elapsed,coverage:b.coverage,value_scope:scope,row_indices:unique(rows).sort((a,b)=>a-b),quality:value===null?"undefined":"defined",value,reasons:unique(reasons),unit};
}
function fullWidth(b,width){return Date.parse(b.end)-Date.parse(b.start)===width*1000}
function eligibility(b,settings,width){
 const out=[];
 if(b.elapsed!=="ended")out.push("INCOMPLETE_BAR");
 if(!fullWidth(b,width))out.push("SHORT_TERMINAL_INTERVAL");
 if(b.coverage!=="full"&&settings.series_scope!=="observed_rows")out.push(b.coverage==="partial"?"INCOMPLETE_COVERAGE":"UNKNOWN_COVERAGE");
 return out;
}
function contiguous(bs){
 return bs.every((b,i)=>i===0||b.segment_index===bs[i-1].segment_index&&b.start===bs[i-1].end);
}
function priceFields(b,names){
 const out=[];for(const n of names){const f=b.fields[n];if(!f||f.value===null)out.push(...(f?.reasons?.length?f.reasons:["MISSING_INPUT"]));}
 return out;
}
function computeBarFeature(id,a,settings){
 const bs=a.bars,width=a.parameters.interval_seconds,priceUnit=a.units.price;
 const observed=settings.series_scope==="observed_rows";
 const scope=observed?"observed_rows":"covered_market_interval";
 const unit=id==="price.true_range"?priceUnit:id==="trade.rate"?"trade/s":"1";
 const n=id==="price.momentum"?settings.momentum_window??5:1;
 const validN=Number.isSafeInteger(n)&&n>=1&&n<=500;
 if(!validN||bs.length*(n+1)>2000000)return {value:null,reasons:[!validN?"INVALID_WINDOW":"CAPACITY_LIMIT"],unit};
 if(observed&&settings.mode!=="exploratory")return {value:null,reasons:["INVALID_SCOPE"],unit};
 const points=bs.map((b,i)=>{
  let v=null,reasons=[],used=[b];
  if(id==="trade.rate"){
   // A rate over the complete time interval requires confirmed coverage, even in exploratory mode.
   reasons=eligibility(b,{series_scope:"covered_market_interval"},width);
   reasons.push(...priceFields(b,["trade_count"]));
   if(!reasons.length)v=rationalValue(div(R(b.fields.trade_count.value),rational(BigInt(width))));
  }else{
   used=bs.slice(Math.max(0,i-n),i+1);
   if(used.length!==n+1||!contiguous(used))reasons.push("INSUFFICIENT_HISTORY");
   for(const x of used)reasons.push(...eligibility(x,settings,width));
   const prev=used[0];
   for(const x of used)reasons.push(...priceFields(x,["close"]));
   if(id==="price.true_range"){
    reasons= reasons.filter(x=>x!=="ORDER_AMBIGUOUS"); // current close is not used by TR
    reasons=[];if(used.length!==2||!contiguous(used))reasons.push("INSUFFICIENT_HISTORY");
    for(const x of used)reasons.push(...eligibility(x,settings,width));
    reasons.push(...priceFields(prev,["close"]),...priceFields(b,["high","low"]));
   }
   if(!reasons.length)try{
    const p=R(prev.fields.close.value);
    if(p.n<=0n)throw Error("INVALID_VALUE");
    if(id==="price.true_range"){
     const h=R(b.fields.high.value),l=R(b.fields.low.value);
     v=rationalValue([sub(h,l),abs(sub(h,p)),abs(sub(l,p))].reduce((x,y)=>compare(x,y)>=0?x:y));
    }else{
     const c=R(b.fields.close.value);
     if(c.n<=0n)throw Error("INVALID_VALUE");
     v=id==="price.return.log"?logRatio(c,p):rationalValue(sub(div(c,p),one));
    }
   }catch(e){reasons.push(e.message==="NUMERIC_RANGE"?"NUMERIC_RANGE":"INVALID_VALUE")}
  }
  const usedScope=id==="trade.rate"?"covered_market_interval":scope;
  const result=point(b,unit,v,reasons,usedScope,used.flatMap(x=>x.row_indices));
  result.coverage=used.every(x=>x.coverage==="full")?"full":used.some(x=>x.coverage==="partial")?"partial":"unknown";
  if(result.coverage!=="full")result.value_scope="observed_rows";
  return result;
 });
 return {value:{kind:"scalar_series",points},unit,reasons:observed?["OBSERVED_ROWS_ONLY"]:[]};
}
function computeVolatility(id,series,settings){
 const ps=series.points,n=settings.volatility_window??20,unit="1";
 if(!Number.isSafeInteger(n)||n<(id==="volatility.return_std"?2:1)||n>500)return {value:null,unit,reasons:["INVALID_WINDOW"]};
 if(ps.length*n>2000000)return {value:null,unit,reasons:["CAPACITY_LIMIT"]};
 const points=ps.map((p,i)=>{
  const w=ps.slice(Math.max(0,i-n+1),i+1);
  const reasons=[];
  if(w.length!==n||!contiguous(w))reasons.push("INSUFFICIENT_HISTORY");
  if(w.some(x=>x.quality!=="defined"||x.value?.kind!=="approximate"))reasons.push("DEPENDENCY_UNAVAILABLE",...w.flatMap(x=>x.reasons));
  let v=null;if(!reasons.length)try{v=dispersion(w.map(x=>x.value.number),id==="volatility.return_std"?"std":"realized")}catch(e){reasons.push("NUMERIC_RANGE")}
  const result=point(p,unit,v,reasons,p.value_scope,w.flatMap(x=>x.row_indices));
  result.coverage=w.every(x=>x.coverage==="full")?"full":w.some(x=>x.coverage==="partial")?"partial":"unknown";
  if(w.some(x=>x.value_scope==="observed_rows"))result.value_scope="observed_rows";
  return result;
 });
 return {value:{kind:"scalar_series",points},unit,reasons:settings.series_scope==="observed_rows"?["OBSERVED_ROWS_ONLY"]:[]};
}
// Board data must be a single confirmed price-level snapshot. No merging across observations.
function boardContext(o,settings,asOf){
 const d=o.data,reasons=[],notes=o.field_notes||[];
 const flagged=path=>notes.some(n=>(path===n.path||path.startsWith(n.path+"/"))&&!["transcribed","user_corrected"].includes(n.status));
 const strict=settings.mode==="point_in_time";
 const mt=o.market_time,precision=mt.precision,t=typeof mt.value==="string"&&mt.value.includes("T")?Date.parse(mt.value):NaN;
 const tau=asOf===null?NaN:Date.parse(asOf),available=o.available_at===null?NaN:Date.parse(o.available_at);
 const span=precision==="second"?1000:precision==="minute"?60000:0;
 if(!Number.isFinite(t)||!span)reasons.push("UNKNOWN_TIME");
 if(!Number.isFinite(available))reasons.push("UNKNOWN_AVAILABILITY");
 if(Number.isFinite(tau)&&(Number.isFinite(t)&&span&&t+span>tau||Number.isFinite(available)&&available>tau))reasons.push("UNAVAILABLE_AS_OF");
 const age=settings.max_book_age_seconds;
 if(Number.isFinite(tau)&&Number.isFinite(t)&&Number.isSafeInteger(age)&&age>=0&&tau-t>age*1000)reasons.push("STALE_OBSERVATION");
 if(strict&&(!Number.isFinite(tau)||!Number.isSafeInteger(age)||age<0))reasons.push("INVALID_SETTINGS");
 if(strict&&reasons.length)return {ok:false,reasons};
 if(d.session_phase!=="continuous"||flagged("/session_phase"))return {ok:false,reasons:unique([...reasons,"UNKNOWN_SESSION"])};
 if(d.aggregation!=="price_level"||flagged("/aggregation")||d.best_bid_confirmed!==true||d.best_ask_confirmed!==true||flagged("/best_bid_confirmed")||flagged("/best_ask_confirmed"))return {ok:false,reasons:unique([...reasons,"UNCONFIRMED_BEST_QUOTE"])};
 function level(side,i){
  const l=d[side]?.[i],path="/"+side+"/"+i;
  if(!l||l.price===null||l.quantity===null||flagged(path+"/price")||flagged(path+"/quantity")||!Number.isSafeInteger(l.quantity)||l.quantity<=0)return null;
  try{const p=R(l.price);return p.n>0n?{p,q:rational(BigInt(l.quantity))}:null}catch{return null}
 }
 const bid=level("bids",0),ask=level("asks",0);
 if(!bid||!ask)return {ok:false,reasons:unique([...reasons,"MISSING_INPUT"])};
 if(compare(bid.p,ask.p)>=0)return {ok:false,reasons:unique([...reasons,"LOCKED_OR_CROSSED_BOOK"])};
 if(!strict)reasons.push("EXPLORATORY_ONLY");
 return {ok:true,bid,ask,level,reasons:unique(reasons),start:Number.isFinite(t)&&span?new Date(t).toISOString():null,end:Number.isFinite(t)&&span?new Date(t+span).toISOString():null};
}
function computeBook(id,ctx,settings,ins,dependencies){
 const unit=["book.imbalance","book.depth_imbalance","book.relative_spread"].includes(id)?"1":ins.currency+"/"+ins.quantity_unit;
 if(!ctx.ok)return {value:null,unit,reasons:ctx.reasons};
 const b=ctx.bid.p,a=ctx.ask.p,B=ctx.bid.q,A=ctx.ask.q;
 let r;
 if(id==="book.spread")r=sub(a,b);
 else if(id==="book.midpoint")r=div(add(a,b),rational(2n));
 else if(id==="book.relative_spread")r=div(fromRationalValue(dependencies[0].value),fromRationalValue(dependencies[1].value));
 else if(id==="book.imbalance")r=div(sub(B,A),add(B,A));
 else if(id==="book.weighted_midpoint")r=div(add(mul(a,B),mul(b,A)),add(B,A));
 else if(id==="book.depth_imbalance"){
  const k=settings.book_depth??5;
  if(!Number.isSafeInteger(k)||k<1||k>1000)return {value:null,unit,reasons:["INVALID_DEPTH",...ctx.reasons]};
  const bids=[],asks=[];
  for(let i=0;i<k;i++){const x=ctx.level("bids",i),y=ctx.level("asks",i);if(!x||!y)return {value:null,unit,reasons:["INSUFFICIENT_DEPTH",...ctx.reasons]};bids.push(x.q);asks.push(y.q)}
  const X=sum(bids),Y=sum(asks);r=div(sub(X,Y),add(X,Y));
 }else return {value:null,unit,reasons:["NOT_IMPLEMENTED"]};
 return {value:rationalValue(r),unit,reasons:ctx.reasons};
}
export {computeBarFeature,computeVolatility,boardContext,computeBook};
