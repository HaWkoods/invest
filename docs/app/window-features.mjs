import {rational,parseDecimal,rationalValue,fromRationalValue,add,sub,mul,div,compare,abs,mean} from "./arithmetic.mjs";
import {approximate,rationalNumber} from "./approximate.mjs";
const uniq=xs=>[...new Set(xs)];
const zero=rational(0n),one=rational(1n),R=fromRationalValue;
const validN=(n,min=1)=>Number.isSafeInteger(n)&&n>=min&&n<=500;
const same=(a,b)=>!!a&&a.segment_index===b.segment_index&&a.end===b.start;
// Lossless half-open index ranges. Sorted, disjoint and non-adjacent.
function mergeRanges(items){
 const ranges=[];
 for(const x of items){
  if(x.row_ranges)ranges.push(...x.row_ranges);
  else for(const i of x.row_indices)ranges.push([i,i+1]);
 }
 ranges.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
 const out=[];for(const [s,e] of ranges){const p=out.at(-1);if(p&&s<=p[1])p[1]=Math.max(p[1],e);else out.push([s,e])}
 return out;
}
function point(b,unit,value,reasons,used,scope){
 const coverage=used.every(x=>x.coverage==="full")?"full":used.some(x=>x.coverage==="partial")?"partial":"unknown";
 return {start:b.start,end:b.end,segment_index:b.segment_index,elapsed:b.elapsed,coverage,value_scope:scope.name==="observed_rows"||coverage!=="full"||used.some(x=>x.value_scope==="observed_rows")?"observed_rows":"covered_market_interval",row_indices:scope.compact?[]:uniq(used.flatMap(x=>x.row_indices)).sort((a,b)=>a-b),...(scope.compact?{row_ranges:mergeRanges(used)}:{}),quality:value===null?"undefined":"defined",value,reasons:uniq(reasons),unit};
}
function input(b,key,a,s){
 const f=b.fields[key],reasons=[];
 if(b.elapsed!=="ended")reasons.push("INCOMPLETE_BAR");
 if(Date.parse(b.end)-Date.parse(b.start)!==a.parameters.interval_seconds*1000)reasons.push("SHORT_TERMINAL_INTERVAL");
 if(b.coverage!=="full"&&s.series_scope!=="observed_rows")reasons.push(b.coverage==="partial"?"INCOMPLETE_COVERAGE":"UNKNOWN_COVERAGE");
 if(!f||f.value===null)reasons.push(...(f?.reasons?.length?f.reasons:["MISSING_INPUT"]));
 return point(b,key==="volume"?a.units.volume:a.units.price,reasons.length?null:rationalValue(parseDecimal(f.value)),reasons,[b],{name:s.series_scope,compact:s.compact_provenance===true});
}
function guarded(b,unit,used,n,scope,fn){
 const reasons=[];
 if(used.length<n||!used.every((p,i)=>i===0||same(used[i-1],p)))reasons.push("INSUFFICIENT_HISTORY");
 if(used.some(p=>p.quality!=="defined"))reasons.push("DEPENDENCY_UNAVAILABLE",...used.filter(p=>p.quality!=="defined").flatMap(p=>p.reasons));
 let v=null;if(!reasons.length)try{v=fn()}catch(e){reasons.push(["ZERO_DENOMINATOR","NUMERIC_RANGE"].includes(e.message)?e.message:"INVALID_VALUE")}
 return point(b,unit,v,reasons,used.length?used:[b],scope);
}
function rolling(ps,n,unit,scope,fn){
 return ps.map((p,i)=>guarded(p,unit,ps.slice(Math.max(0,i-n+1),i+1),n,scope,()=>fn(ps.slice(i-n+1,i+1).map(x=>R(x.value)))));
}
function smooth(ps,n,alpha,unit,scope){
 let run=[],state=null,budget=0;const out=[];
 for(let i=0;i<ps.length;i++){
  const p=ps[i];
  if(!same(ps[i-1],p)){run=[];state=null}
  if(p.quality!=="defined"){run=[];state=null;out.push(point(p,unit,null,["DEPENDENCY_UNAVAILABLE",...p.reasons],[p],scope));continue}
  run.push(p);budget+=run.reduce((v,x)=>v+(x.row_ranges?.length??x.row_indices.length),0);
  if(run.length>2000||budget>2000000)throw Error("CAPACITY_LIMIT");
  if(run.length<n){out.push(point(p,unit,null,["INSUFFICIENT_HISTORY"],run,scope));continue}
  const x=R(p.value);
  state=state===null?mean(run.slice(0,n).map(y=>R(y.value))):add(mul(alpha,x),mul(sub(one,alpha),state));
  out.push(point(p,unit,rationalValue(state),[],run,scope));
 }
 return out;
}
function pair(a,b,unit,scope,fn){
 const used=[a,b],reasons=[];
 if(a.start!==b.start||a.end!==b.end||a.segment_index!==b.segment_index)reasons.push("DEPENDENCY_MISALIGNED");
 if(used.some(x=>x.quality!=="defined"))reasons.push("DEPENDENCY_UNAVAILABLE",...used.filter(x=>x.quality!=="defined").flatMap(x=>x.reasons));
 let v=null;if(!reasons.length)try{v=fn(R(a.value),R(b.value))}catch(e){reasons.push(e.message==="ZERO_DENOMINATOR"?"ZERO_DENOMINATOR":"INVALID_VALUE")}
 return point(a,unit,v,reasons,used,scope);
}
function bundle(p,components,unit,scope){
 const entries=Object.entries(components),used=entries.map(x=>x[1]);
 return point(p,unit,used.some(x=>x.quality==="defined")?Object.fromEntries(entries.map(([k,x])=>[k,{value:x.value,quality:x.quality,reasons:x.reasons}])):null,uniq(used.flatMap(x=>x.reasons)),used,scope);
}
function computeWindow(id,a,s,deps){
 const bs=a.bars,scope={name:s.series_scope,compact:s.compact_provenance===true},price=a.units.price;
 const unit=id==="oscillator.rsi"?"percent":["volume.relative","ma.deviation"].includes(id)?"1":price;
 const fail=reason=>({value:null,unit,reasons:[reason]});
 const n=({"ma.sma":s.sma_window,"ma.deviation":s.sma_window,"band.bollinger":s.sma_window,"ma.ema":s.ema_window,"volatility.atr":s.atr_window,"oscillator.rsi":s.rsi_window,"volume.relative":s.volume_window,"price.channel":s.channel_window})[id];
 if(id!=="oscillator.macd"&&!validN(n,id==="band.bollinger"?2:1))return fail("INVALID_WINDOW");
 if(id==="oscillator.macd"&&(!validN(s.macd_fast)||!validN(s.macd_slow)||!validN(s.macd_signal)||s.macd_fast>=s.macd_slow))return fail("INVALID_WINDOW");
 if(Math.max(bs.length,scope.compact?bs.reduce((v,b)=>v+mergeRanges([b]).length,0):a.source_row_count)*Math.max(1,n??s.macd_slow)>2000000)return fail("CAPACITY_LIMIT");
 const close=()=>bs.map(b=>input(b,"close",a,s));
 let points,kind="scalar_series";
 try{
  if(id==="ma.sma")points=rolling(close(),n,unit,scope,x=>rationalValue(mean(x)));
  else if(id==="ma.ema")points=smooth(close(),n,rational(2n,BigInt(n+1)),unit,scope);
  else if(id==="volatility.atr")points=smooth(deps[0].value.points,n,rational(1n,BigInt(n)),unit,scope);
  else if(id==="ma.deviation")points=close().map((p,i)=>pair(p,deps[1].value.points[i],unit,scope,(c,m)=>rationalValue(sub(div(c,m),one))));
  else if(id==="band.bollinger"){
   const k=parseDecimal(s.bollinger_k);if(k.n<0n)return fail("INVALID_MULTIPLIER");
   const cp=close(),mid=deps[1].value.points;kind="structured_series";
   points=cp.map((p,i)=>{
    const w=cp.slice(Math.max(0,i-n+1),i+1),m=mid[i];
    const band=guarded(p,unit,w,n,scope,()=>{
     if(m.quality!=="defined")throw Error("INVALID_VALUE");
     const avg=R(m.value),variance=mean(w.map(q=>{const d=sub(R(q.value),avg);return mul(d,d)}));
     const offset=Math.sqrt(rationalNumber(mul(mul(k,k),variance))),center=rationalNumber(avg);
     return {upper:approximate(center+offset,"binary64_bollinger"),lower:approximate(center-offset,"binary64_bollinger")};
    });
    return bundle(p,{middle:m,upper:{...band,value:band.value?.upper??null},lower:{...band,value:band.value?.lower??null}},unit,scope);
   });
  }else if(id==="oscillator.rsi"){
   const cp=close(),diff=cp.map((p,i)=>guarded(p,price,cp.slice(Math.max(0,i-1),i+1),2,scope,()=>rationalValue(sub(R(p.value),R(cp[i-1].value)))));
   const part=sign=>diff.map(p=>p.value===null?p:{...p,value:rationalValue(compare(R(p.value),zero)*sign>0?abs(R(p.value)):zero)});
   const alpha=rational(1n,BigInt(n)),g=smooth(part(1),n,alpha,price,scope),l=smooth(part(-1),n,alpha,price,scope);
   points=g.map((p,i)=>pair(p,l[i],unit,scope,(G,L)=>rationalValue(mul(rational(100n),div(G,add(G,L))))));
  }else if(id==="oscillator.macd"){
   const f=deps[0].value.points,l=deps[1].value.points;
   const line=f.map((p,i)=>pair(p,l[i],unit,scope,(x,y)=>rationalValue(sub(x,y))));
   const signal=smooth(line,s.macd_signal,rational(2n,BigInt(s.macd_signal+1)),unit,scope);
   const hist=line.map((p,i)=>pair(p,signal[i],unit,scope,(x,y)=>rationalValue(sub(x,y))));
   kind="structured_series";points=line.map((p,i)=>bundle(p,{macd:p,signal:signal[i],histogram:hist[i]},unit,scope));
  }else if(id==="volume.relative"){
   const vp=bs.map(b=>input(b,"volume",a,s));
   points=vp.map((p,i)=>guarded(p,unit,vp.slice(Math.max(0,i-n),i+1),n+1,scope,()=>rationalValue(div(R(p.value),mean(vp.slice(i-n,i).map(q=>R(q.value)))))));
  }else if(id==="price.channel"){
   const hs=bs.map(b=>input(b,"high",a,s)),ls=bs.map(b=>input(b,"low",a,s));
   const prior=(ps,i,p,fn)=>{
    const w=ps.slice(Math.max(0,i-n),i);
    if(!same(w.at(-1),p))return point(p,unit,null,["INSUFFICIENT_HISTORY"],w.length?w:[p],scope);
    if(p.elapsed!=="ended"||Date.parse(p.end)-Date.parse(p.start)!==a.parameters.interval_seconds*1000)return point(p,unit,null,["INCOMPLETE_BAR"],w,scope);
    return guarded(p,unit,w,n,scope,()=>rationalValue(w.map(x=>R(x.value)).reduce(fn)));
   };
   kind="structured_series";points=bs.map((p,i)=>bundle(p,{upper:prior(hs,i,p,(x,y)=>compare(x,y)>=0?x:y),lower:prior(ls,i,p,(x,y)=>compare(x,y)<=0?x:y)},unit,scope));
  }else return fail("NOT_IMPLEMENTED");
 }catch(e){return fail(e.message==="CAPACITY_LIMIT"?"CAPACITY_LIMIT":e.message==="INVALID_DECIMAL"?"INVALID_MULTIPLIER":"INVALID_VALUE")}
 return {value:{kind,points},unit,reasons:scope.name==="observed_rows"?["OBSERVED_ROWS_ONLY"]:[]};
}
export {computeWindow,mergeRanges};
