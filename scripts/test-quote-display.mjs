import assert from "node:assert/strict";
import {quoteDisplay} from "../docs/app/csv-ui.mjs";
function tests(display,assert){
 const f=(value,reason=null)=>({value,reason}),r={first_candidates:["315","316"],last_candidates:["318","319"]};
 const eq=(a,b)=>assert(JSON.stringify(a)===JSON.stringify(b),JSON.stringify(a)+" != "+JSON.stringify(b));
 eq(display("first_price",f(null,"ORDER_AMBIGUOUS"),r),{value:"315 円 / 316 円",note:"候補値・同一時刻内の約定順序が不明"});
 eq(display("last_price",f(null,"ORDER_AMBIGUOUS"),r).value,"318 円 / 319 円");
 eq(display("first_price",f("315"),r).value,"315 円");
 eq(display("first_price",f(null,"MISSING_PRICE"),r),{value:"—",note:"価格の欠測"});
 eq(display("volume",f("1234567"),r).value,"1,234,567");
 eq(display("vwap",f({numerator:"1000015",denominator:"10000"}),r).value,"100.0015 円");
 eq(display("vwap",f({numerator:"200003",denominator:"2000"}),r).value,"100.0015 円");
 eq(display("vwap",f({numerator:"1",denominator:"3"}),r).value,"0.3333 円");
 eq(display("vwap",f({numerator:"20001",denominator:"20000"}),r).value,"1.0001 円");
 return 9;
}
console.log("OK "+tests(quoteDisplay,assert.ok)+" tests");
