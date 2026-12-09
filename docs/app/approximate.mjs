import {div,sub,rational,compare,abs} from "./arithmetic.mjs";
// Approximate operations are not represented as exact rational values.
function approximate(value,method){
 if(!Number.isFinite(value))throw Error("NUMERIC_RANGE");
 return {kind:"approximate",number:Object.is(value,-0)?0:value,method,error_bound:null};
}
function rationalNumber(a){
 const x=Number(a.n)/Number(a.d);
 if(!Number.isFinite(x)||(x===0&&a.n!==0n))throw Error("NUMERIC_RANGE");
 return x;
}
function logRatio(a,b){
 if(a.n<=0n||b.n<=0n)throw Error("INVALID_VALUE");
 const r=div(a,b),delta=sub(r,rational(1n));
 // log1p avoids cancellation near 1; log(r) avoids a rounded -1 for small r.
 const x=compare(abs(delta),rational(1n,2n))<=0?Math.log1p(rationalNumber(delta)):Math.log(rationalNumber(r));
 return approximate(x,"binary64_log_ratio");
}
function dispersion(values,kind){
 if(!values.length||kind==="std"&&values.length<2)throw Error("INSUFFICIENT_HISTORY");
 if(!values.every(Number.isFinite))throw Error("NUMERIC_RANGE");
 // Two-pass population variance; no annualization.
 const m=kind==="std"?values.reduce((a,x)=>a+x,0)/values.length:0;
 const s=values.reduce((a,x)=>a+(x-m)**2,0);
 return approximate(Math.sqrt(kind==="std"?s/values.length:s),kind==="std"?"binary64_population_std":"binary64_realized_volatility");
}
export {approximate,logRatio,dispersion,rationalNumber};
