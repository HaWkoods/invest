import {rational,parseDecimal,rationalValue,add,sub,mul,div,compare,mean} from "./arithmetic.mjs";
const zero=rational(0n),rv=rationalValue;
const time=s=>{
 if(typeof s!=="string")return NaN;
 const m=/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(Z|[+-]\d\d:\d\d)$/.exec(s);
 if(!m)return NaN;
 const y=+m[1],mo=+m[2],d=+m[3],leap=y%4===0&&(y%100!==0||y%400===0);
 if(mo<1||mo>12||d<1||d>[31,leap?29:28,31,30,31,30,31,31,30,31,30,31][mo-1]||+m[4]>23||+m[5]>59||+m[6]>59||m[7]!=="Z"&&(+m[7].slice(1,3)>23||+m[7].slice(4)>59))return NaN;
 return Date.parse(s);
};
// Half-open integer-second range, single JST day. No assumption of full-market coverage.
// In this initial version only explicitly exploratory observed-row ranges are supported.
function rangeEvidence(obs,start,end,asOf,cfg,profile=false){
 const fail=(state,reason,evidence=null)=>({state,reason,evidence});
 if(cfg.mode!=="exploratory"||cfg.series_scope!=="observed_rows")return fail("unknown","RANGE_REQUIRES_EXPLORATORY_OBSERVED_ROWS");
 const a=time(start),b=time(end),tau=time(asOf);
 if(![a,b,tau].every(Number.isFinite))return fail("unknown","RANGE_TIME_REQUIRED");
 if(a>=b||b>tau)return fail("fail","INVALID_RANGE");
 if(new Date(a+32400000).toISOString().slice(0,10)!==new Date(b-1000+32400000).toISOString().slice(0,10))return fail("fail","RANGE_SINGLE_JST_DAY_REQUIRED");
 if(cfg.time_precision!=="second"||typeof cfg.time_basis!=="string"||!cfg.time_basis.trim())return fail("unknown","TIME_PRECISION_REQUIRED");
 let step=null;
 if(profile){try{step=parseDecimal(cfg.profile_bin_width??"1");if(compare(step,zero)<=0)return fail("fail","INVALID_BIN_WIDTH")}catch{return fail("fail","INVALID_BIN_WIDTH")}}
 const notes=new Set((obs.field_notes??[]).filter(n=>!["transcribed","user_corrected"].includes(n.status)).map(n=>n.path)),flag=path=>{const parts=path.split("/");return parts.some((_,i)=>notes.has(parts.slice(0,i+1).join("/")))};
 const rows=[],unknown=[];let total=zero,turnover=zero,lastTime=-Infinity,lastPrices=new Map();
 const bins=new Map();
 for(const [i,r] of (obs.data.trades??[]).entries()){
  const path="/trades/"+i,t=time(r.trade_time);
  if(!Number.isFinite(t)||flag(path+"/trade_time")){unknown.push(i);continue}
  if(t<a||t>=b)continue;
  if(flag(path+"/price")||flag(path+"/quantity")||!Number.isSafeInteger(r.quantity)||r.quantity<=0)return fail("unknown","RANGE_PRICE_OR_QUANTITY_MISSING");
  let p;try{p=parseDecimal(r.price);if(p.n<=0n)throw Error()}catch{return fail("unknown","RANGE_PRICE_OR_QUANTITY_MISSING")}
  const q=rational(BigInt(r.quantity));rows.push(i);total=add(total,q);turnover=add(turnover,mul(p,q));
  if(t>lastTime){lastTime=t;lastPrices=new Map()}if(t===lastTime)lastPrices.set(p.n+"/"+p.d,p);
  if(profile){const k=div(p,step),index=k.n/k.d,key=index.toString();bins.set(key,add(bins.get(key)??zero,q));if(bins.size>10000)return fail("unknown","PROFILE_CAPACITY_LIMIT")}
 }
 if(unknown.length)return fail("unknown","UNKNOWN_ROW_TIME");
 if(!rows.length)return fail("unknown","NO_OBSERVED_ROWS");
 const evidence={kind:"range_ticks_v1",observation_id:obs.id,start,end,cutoff:asOf,row_indices:rows,quantity:rv(total),turnover:rv(turnover),last_candidates:[...lastPrices.values()].sort(compare).map(x=>rv(x)),last_time:new Date(lastTime).toISOString(),scope:"observed_rows",bin_width:step?rv(step):null};
 const result={state:"pass",reason:"OBSERVED_RANGE_ROWS",evidence,total,vwap:div(turnover,total),last:lastPrices.size===1?[...lastPrices.values()][0]:null};
 if(profile){
  const ordered=[...bins].sort((a,b)=>BigInt(a[0])<BigInt(b[0])?-1:1),max=ordered.reduce((m,x)=>compare(x[1],m)>0?x[1]:m,zero);
  result.profile={kind:"volume_distribution",bins:ordered.map(([i,q])=>({lower:rv(mul(rational(BigInt(i)),step)),upper:rv(mul(rational(BigInt(i)+1n),step)),quantity:rv(q),mass:rv(div(q,total))})),total_quantity:rv(total)};
  result.modal=result.profile.bins.filter(x=>x.quantity.numerator===rv(max).numerator&&x.quantity.denominator===rv(max).denominator).map(x=>({lower:x.lower,upper:x.upper}));
 }
 return result;
}
function isqrt(n){if(n<0n)throw Error("NEGATIVE");if(n<2n)return n;let x=1n<<BigInt(Math.ceil(n.toString(2).length/2));for(;;){const y=(x+n/x)/2n;if(y>=x)return x;x=y}}
function sqrtExact(v){const n=isqrt(v.n),d=isqrt(v.d);return n*n===v.n&&d*d===v.d?rational(n,d):null}
function bollingerExact(bars,target,n,k,scope,width){
 if(!target)return null;const i=bars.indexOf(target),w=bars.slice(Math.max(0,i-n+1),i+1);
 if(w.length!==n||w.some((b,j)=>b.elapsed!=="ended"||Date.parse(b.end)-Date.parse(b.start)!==width*1000||scope!=="observed_rows"&&b.coverage!=="full"||b.fields.close.quality!=="defined"||j>0&&(b.segment_index!==w[j-1].segment_index||b.start!==w[j-1].end)))return null;
 try{
  const ps=w.map(b=>parseDecimal(b.fields.close.value)),mu=mean(ps),d=sub(ps.at(-1),mu),v=mean(ps.map(p=>{const x=sub(p,mu);return mul(x,x)})),threshold=mul(mul(k,k),v);
  const side=compare(mul(d,d),threshold),sign=compare(d,zero),sigma=sqrtExact(v);
  return {position:side>0?(sign>0?"above":"below"):side===0?(sign>0?"upper_boundary":sign<0?"lower_boundary":"both_boundaries"):"inside",z:sigma&&sigma.n>0n?div(d,sigma):d.n===0n&&v.n>0n?zero:null,width:k.n===0n?zero:sigma?mul(rational(2n),mul(k,sigma)):null,evidence:{kind:"bollinger_exact_v1",bar_starts:w.map(b=>b.start),mean:rv(mu),variance:rv(v),multiplier:rv(k),difference:rv(d),squared_threshold:rv(threshold)}};
 }catch{return null}
}
export {rangeEvidence,bollingerExact};
