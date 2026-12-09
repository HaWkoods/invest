import {parseDecimal,rational,add,mul,div,compare,rationalValue} from "./arithmetic.mjs";
// All fields are derived from ONE trade observation. They describe observed rows, never certified full-market quotes.
function summarizeQuote(observation,day,cutoff=null){
 if(observation.kind!=="trades"||!Array.isArray(observation.data.trades)||!/^\d{4}-\d{2}-\d{2}$/.test(day))throw Error("Trade observation and JST date required");
 const tau=cutoff===null?Infinity:Date.parse(cutoff);if(!Number.isFinite(tau)&&tau!==Infinity)throw Error("Invalid cutoff");
 const notes=new Map(observation.field_notes.map(n=>[n.path,n.status])),flagged=path=>{const parts=path.split("/");return parts.some((_,i)=>{const n=notes.get(parts.slice(0,i+1).join("/"));return n&&!["transcribed","user_corrected"].includes(n)})};
 const rows=[];let unknownTime=0;
 observation.data.trades.forEach((r,i)=>{
  if(!r.trade_time||flagged("/trades/"+i+"/trade_time")){unknownTime++;return}
  const t=Date.parse(r.trade_time);if(!Number.isFinite(t)){unknownTime++;return}
  if(t>=tau||new Date(t+9*3600000).toISOString().slice(0,10)!==day)return;
  rows.push({...r,i,t});
 });
 const f=(value,reason=null)=>({value,reason}),empty=reason=>f(null,reason);
 const vals={};for(const k of ["first_price","last_price","high","low","volume","turnover","vwap","row_count"])vals[k]=empty("NO_OBSERVED_ROWS");
 vals.row_count=f(String(rows.length));
 const result={kind:"observed_quote_summary",version:"0.1",observation_id:observation.id,source_ids:[...observation.source_ids],instrument_id:observation.instrument_id,day,cutoff,value_scope:"observed_rows",coverage:"unknown",unknown_time_rows:unknownTime,fields:vals,first_candidates:[],last_candidates:[],row_indices:rows.map(r=>r.i)};
 if(!rows.length)return result;
 const priced=rows.every(r=>r.price!==null&&!flagged("/trades/"+r.i+"/price")),qty=rows.every(r=>Number.isSafeInteger(r.quantity)&&r.quantity>0&&!flagged("/trades/"+r.i+"/quantity"));
 if(rows.some(r=>r.quantity===0)){for(const k of Object.keys(vals))if(k!=="row_count")vals[k]=empty("UNCONFIRMED_TRADE");return result}
 const first=rows.reduce((a,r)=>Math.min(a,r.t),Infinity),last=rows.reduce((a,r)=>Math.max(a,r.t),-Infinity);
 for(const [key,t,candidates] of [["first_price",first,"first_candidates"],["last_price",last,"last_candidates"]]){
  const rr=rows.filter(r=>r.t===t);
  if(rr.some(r=>r.price===null||flagged("/trades/"+r.i+"/price"))){vals[key]=empty("MISSING_PRICE");continue}
  const ps=[...new Set(rr.map(r=>rationalValue(parseDecimal(r.price),Math.min(80,r.price.length)).decimal))];
  result[candidates]=ps;vals[key]=ps.length===1?f(ps[0]):empty("ORDER_AMBIGUOUS");
 }
 if(qty)vals.volume=f(rows.reduce((a,r)=>a+BigInt(r.quantity),0n).toString());else vals.volume=empty("MISSING_QUANTITY");
 if(priced){
  const ps=rows.map(r=>parseDecimal(r.price)),p=(x,y)=>compare(x,y);
  const exact=x=>rationalValue(x,80).decimal;
  vals.high=f(exact(ps.reduce((a,b)=>p(a,b)>=0?a:b)));vals.low=f(exact(ps.reduce((a,b)=>p(a,b)<=0?a:b)));
  if(qty){const a=rows.reduce((s,r,i)=>add(s,mul(ps[i],rational(BigInt(r.quantity)))),rational(0n));vals.turnover=f(exact(a));vals.vwap=f(rationalValue(div(a,rational(BigInt(vals.volume.value)))))}
  else{vals.turnover=empty("MISSING_QUANTITY");vals.vwap=empty("MISSING_QUANTITY")}
 }else for(const k of ["high","low","turnover","vwap"])vals[k]=empty("MISSING_PRICE");
 return result;
}
export {summarizeQuote};
