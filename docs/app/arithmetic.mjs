// Exact rational arithmetic. Never accept JS floating-point input as an exact decimal.
function gcd(a,b){a=a<0n?-a:a;b=b<0n?-b:b;while(b){[a,b]=[b,a%b]}return a}
function rational(n,d=1n){
 if(typeof n!=="bigint"||typeof d!=="bigint")throw new TypeError("BigInt required");
 if(d===0n)throw new RangeError("ZERO_DENOMINATOR");
 if(d<0n){n=-n;d=-d}
 const g=gcd(n,d);return Object.freeze({n:n/g,d:d/g});
}
function parseDecimal(s){
 if(typeof s!=="string"||s.length>1024||!/^-?(0|[1-9]\d*)(\.\d+)?$/.test(s))throw new TypeError("INVALID_DECIMAL");
 const neg=s.startsWith("-"),[i,f=""]=s.replace(/^-/,"").split(".");
 return rational(BigInt(i+f)*(neg?-1n:1n),10n**BigInt(f.length));
}
function add(a,b){return rational(a.n*b.d+b.n*a.d,a.d*b.d)}
function sub(a,b){return rational(a.n*b.d-b.n*a.d,a.d*b.d)}
function mul(a,b){return rational(a.n*b.n,a.d*b.d)}
function div(a,b){return rational(a.n*b.d,a.d*b.n)}
function compare(a,b){const x=a.n*b.d-b.n*a.d;return x<0n?-1:x>0n?1:0}
function abs(a){return rational(a.n<0n?-a.n:a.n,a.d)}
function sum(xs){return xs.reduce(add,rational(0n))}
function mean(xs){if(!xs.length)throw new RangeError("EMPTY_SAMPLE");return div(sum(xs),rational(BigInt(xs.length)))}
function scaledDecimal(n,places){
 const neg=n<0n,s=(neg?-n:n).toString().padStart(places+1,"0");
 const out=places?(s.slice(0,-places)+"."+s.slice(-places)).replace(/0+$/,"").replace(/\.$/,""):s;
 return neg&&out!=="0"?"-"+out:out;
}
function rationalValue(a,places=12){
 if(!Number.isInteger(places)||places<0||places>100)throw new RangeError("INVALID_PRECISION");
 const sign=a.n<0n?-1n:1n,n=a.n*sign,f=10n**BigInt(places),rounded=(2n*n*f+a.d)/(2n*a.d);
 return {decimal:scaledDecimal(sign*rounded,places),numerator:a.n.toString(),denominator:a.d.toString(),rounding:"half_up",decimal_places:places};
}
function fromRationalValue(v){
 if(!v||typeof v.numerator!=="string"||typeof v.denominator!=="string"||!/^-?(0|[1-9]\d*)$/.test(v.numerator)||!/^[1-9]\d*$/.test(v.denominator))throw new TypeError("INVALID_RATIONAL");
 const a=rational(BigInt(v.numerator),BigInt(v.denominator)),expected=rationalValue(a,v.decimal_places);
 for(const k of Object.keys(expected))if(v[k]!==expected[k])throw new TypeError("INVALID_RATIONAL");
 return a;
}
export {rational,parseDecimal,add,sub,mul,div,compare,abs,sum,mean,rationalValue,fromRationalValue};
