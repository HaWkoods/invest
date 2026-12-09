import assert from "node:assert/strict";
import * as Q from "../docs/app/quote-summary.mjs";
function tests(Q,assert){
 const r=(time,price,quantity)=>({trade_time:"2026-12-09T"+time+"+09:00",price,quantity,sequence_id:null,aggressor_side:"unknown"});
 const o={id:"fixture",kind:"trades",instrument_id:"test",source_ids:["test"],field_notes:[],data:{trades:[r("15:30:00","140",100),r("09:00:00","100",100),r("09:30:00","120",300),r("09:30:00","120",300),r("11:30:00","110",100),r("12:30:00","130",200),r("09:30:01","150",100),{...r("09:30:00","999",100),trade_time:"2026-12-08T09:30:00+09:00"}]}};
 const d="2026-12-09",run=(preset,a,b,obs=o)=>Q.summarizeVWAP(obs,d,preset,a,b),eq=(x,y)=>assert(JSON.stringify(x)===JSON.stringify(y),JSON.stringify(x)+" != "+JSON.stringify(y));let n=0;
 const test=(name,f)=>{try{f();n++}catch(e){throw Error(name+": "+e.message)}};
 test("whole day unchanged",()=>eq(run("day").fields,Q.summarizeQuote(o,d).fields));
 test("range inclusive second exact",()=>{const x=run("custom","09:00","09:30:00");eq(x.row_indices,[1,2,3]);eq(x.fields.volume.value,"700");eq(x.fields.vwap.value.numerator,"820");eq(x.fields.vwap.value.denominator,"7")});
 test("equal endpoints retain all same-second trades",()=>eq(run("custom","09:30","09:30").row_indices,[2,3]));
 test("morning includes closing auction second",()=>eq(run("morning").row_indices,[1,2,3,4,6]));
 test("afternoon includes closing auction second",()=>eq(run("afternoon").row_indices,[0,5]));
 test("empty range undefined",()=>{const x=run("custom","10:00","10:05");eq(x.fields.vwap.value,null);eq(x.fields.row_count.value,"0")});
 test("reverse range refused",()=>{let ok=false;try{run("custom","10:01","10:00")}catch{ok=true}assert(ok)});
 test("invalid clock refused",()=>{let ok=false;try{run("custom","25:00","26:00")}catch{ok=true}assert(ok)});
 test("missing quantity not silently dropped",()=>{const x=JSON.parse(JSON.stringify(o));x.data.trades[2].quantity=null;eq(run("custom","09:30","09:30",x).fields.vwap.value,null)});
 test("unknown coverage remains unknown",()=>eq(run("morning").coverage,"unknown"));
 test("input preserved and row order unchanged",()=>{const s=JSON.stringify(o);run("custom","09:00","15:30");eq(JSON.stringify(o),s)});
 test("midnight end does not include following day",()=>eq(Q.vwapRange(d,"custom","23:59:59","23:59:59").cutoff,"2026-12-09T15:00:00.000Z"));
 test("quote cutoff legacy exclusive",()=>eq(Q.summarizeQuote(o,d,d+"T09:30:00+09:00").row_indices,[1]));
 return n;
}
console.log("OK "+tests(Q,assert.ok)+" tests");
