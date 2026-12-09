import {rational,parseDecimal,rationalValue,fromRationalValue,add,sub,mul,div,compare,mean,abs,sum} from "./arithmetic.mjs";
import {extractSample,ar1Fit,autocorrelations} from "./statistical-theories.mjs";
const z=rational(0n),one=rational(1n),rv=rationalValue,R=fromRationalValue;
const finite=Number.isFinite,integer=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b;
const bad=(reason,state="unknown")=>({state,reason,evidence:null});
const numeric=x=>Number(x.n)/Number(x.d);
const approx=(number,method)=>({kind:"approximate",number,method,error_bound:null});
function ouFit(sample,cfg){
 const n=sample.prices.length,split=cfg.ou_train_count,lag=cfg.ou_lag,h=cfg.ou_horizon_steps;
 if([split,lag,h].some(x=>x===undefined))return bad("EXPLICIT_OU_SETTINGS_REQUIRED");
 if(!integer(split,30,n-10)||!integer(lag,1,Math.min(30,split-2))||!integer(h,1,30))return bad("INVALID_OU_SETTINGS","fail");
 const f=ar1Fit(sample.prices.slice(0,split));
 if(!f)return bad("SINGULAR_OU_DESIGN");
 const evidence={kind:"ou_price_ols_v1",sample:sample.evidence,train_count:split,holdout_count:n-split,train_end:sample.evidence.bar_starts[split],phi:rv(f.phi),intercept:rv(f.intercept),residual_variance:rv(f.variance),horizon_steps:h,step_seconds:cfg.interval_seconds,forecast_origin:sample.evidence.end,validation:"not_evaluated"};
 // The discrete OU transition must have positive autoregressive coefficient below one.
 if(compare(f.phi,z)<=0||compare(f.phi,one)>=0)return {state:"fail",reason:"OU_PHI_OUTSIDE_OPEN_UNIT_INTERVAL",evidence};
 if(f.variance.n<=0n)return {state:"unknown",reason:"DEGENERATE_OU_RESIDUALS",evidence};
 const acf=autocorrelations(f.residuals,lag);
 if(!acf)return {state:"unknown",reason:"OU_RESIDUAL_ACF_UNDEFINED",evidence};
 const mu=div(f.intercept,sub(one,f.phi)),phi=numeric(f.phi),k=-Math.log(phi)/cfg.interval_seconds,v=numeric(f.variance),sigma=Math.sqrt(2*k*v/(-Math.expm1(-2*k*cfg.interval_seconds))),half=Math.log(2)/k;
 if(![phi,k,v,sigma,half,numeric(mu)].every(finite)||!(k>0&&sigma>0&&half>0))return {state:"unknown",reason:"OU_NUMERIC_RANGE",evidence};
 let p=one;for(let j=0;j<h;j++)p=mul(p,f.phi);
 const conditional=add(mu,mul(p,sub(sample.prices.at(-1),mu)));
 const errors=sample.prices.slice(split).map((x,j)=>sub(x,add(f.intercept,mul(f.phi,sample.prices[split+j-1]))));
 const baseline=sample.prices.slice(split).map((x,j)=>sub(x,sample.prices[split+j-1]));
 Object.assign(evidence,{mean_level:rv(mu),kappa:approx(k,"binary64_ou_kappa_per_second"),sigma:approx(sigma,"binary64_ou_diffusion_per_sqrt_second"),half_life:approx(half,"binary64_ou_half_life_seconds"),conditional_mean:rv(conditional),last_price:rv(sample.prices.at(-1)),residual_acf:acf.map(x=>rv(x)),holdout_mse:rv(mean(errors.map(x=>mul(x,x)))),random_walk_holdout_mse:rv(mean(baseline.map(x=>mul(x,x))))});
 if(cfg.ou_max_abs_residual_acf===undefined)return {state:"unknown",reason:"EXPLICIT_OU_DIAGNOSTIC_REQUIRED",evidence};
 let limit;try{limit=parseDecimal(cfg.ou_max_abs_residual_acf);if(limit.n<0n||compare(limit,one)>0)throw Error()}catch{return {state:"fail",reason:"INVALID_OU_DIAGNOSTIC","evidence":evidence}}
 if(acf.some(x=>compare(abs(x),limit)>0))return {state:"fail",reason:"OU_RESIDUAL_ACF_LIMIT_EXCEEDED",evidence};
 return {state:"pass",reason:"OU_OPERATIONAL_DIAGNOSTIC_PASSED",evidence};
}
// Beta-Bernoulli with explicit positive prior; exact conjugate update. Nonpositive returns count as failures.
function bayesSign(sample,cfg){
 if(cfg.bayes_alpha===undefined||cfg.bayes_beta===undefined)return bad("EXPLICIT_BETA_PRIOR_REQUIRED");
 let a,b;try{a=parseDecimal(cfg.bayes_alpha);b=parseDecimal(cfg.bayes_beta);if(a.n<=0n||b.n<=0n)throw Error()}catch{return bad("INVALID_BETA_PRIOR","fail")}
 const n=sample.returns.length,up=sample.returns.filter(x=>x.n>0n).length;
 const A=add(a,rational(BigInt(up))),B=add(b,rational(BigInt(n-up))),total=add(A,B);
 return {state:"pass",reason:"EXACT_BETA_BERNOULLI_UPDATE",evidence:{kind:"beta_bernoulli_sign_v1",sample:sample.evidence,prior:{alpha:rv(a),beta:rv(b)},positive_count:up,nonpositive_count:n-up,posterior:{kind:"beta",alpha:rv(A),beta:rv(B)},next_positive_probability:rv(div(A,total)),next_nonpositive_probability:rv(div(B,total)),calibration:"not_evaluated"}};
}
// Seeded simulation of the EXACT sampled OU transition. This is discrete monitoring, NOT continuous first passage.
function sampledExit(ou,cfg){
 if(!ou?.evidence?.kappa)return bad("OU_FIT_REQUIRED");
 const {exit_lower:l,exit_upper:u,exit_steps:h,exit_paths:N,exit_seed:seed}=cfg;
 if([l,u,h,N,seed].some(x=>x===undefined))return bad("EXPLICIT_EXIT_SETTINGS_REQUIRED");
 let lo,hi,x;try{lo=parseDecimal(l);hi=parseDecimal(u);x=R(ou.evidence.last_price)}catch{return bad("INVALID_EXIT_BOUNDS","fail")}
 if(compare(lo,x)>=0||compare(x,hi)>=0||!integer(h,1,120)||!integer(N,100,10000)||!integer(seed,1,4294967295)||N*h>1000000)return bad("INVALID_EXIT_SETTINGS","fail");
 const lower=numeric(lo),upper=numeric(hi),initial=numeric(x),phi=numeric(R(ou.evidence.phi)),intercept=numeric(R(ou.evidence.intercept)),sd=Math.sqrt(numeric(R(ou.evidence.residual_variance)));
 if(![lower,upper,initial,phi,intercept,sd].every(finite)||!(lower<initial&&initial<upper&&sd>0&&phi>0&&phi<1))return bad("EXIT_NUMERIC_RANGE");
 let state=seed>>>0;
 const uniform=()=>{state^=state<<13;state^=state>>>17;state^=state<<5;return ((state>>>0)+0.5)/4294967296};
 const normal=()=>Math.sqrt(-2*Math.log(uniform()))*Math.cos(2*Math.PI*uniform());
 const up=Array(h).fill(0),down=Array(h).fill(0);let survived=0;
 for(let i=0;i<N;i++){let y=initial,hit=false;for(let j=0;j<h;j++){y=intercept+phi*y+sd*normal();if(!finite(y))return bad("EXIT_NUMERIC_RANGE");if(y>=upper){up[j]++;hit=true;break}if(y<=lower){down[j]++;hit=true;break}}if(!hit)survived++}
 const U=up.reduce((a,b)=>a+b,0),D=down.reduce((a,b)=>a+b,0),p=U/N;
 return {state:"pass",reason:"DISCRETE_OU_EXIT_SIMULATION_ONLY",evidence:{kind:"sampled_ou_exit_v1",monitoring:"discrete_endpoints",seed,paths:N,steps:h,step_seconds:cfg.interval_seconds,lower:rv(lo),upper:rv(hi),initial:rv(x),upper_counts:up,lower_counts:down,survived,upper_probability_estimate:rv(rational(BigInt(U),BigInt(N))),lower_probability_estimate:rv(rational(BigInt(D),BigInt(N))),survival_probability_estimate:rv(rational(BigInt(survived),BigInt(N))),upper_mc_standard_error:approx(Math.sqrt(p*(1-p)/N),"binary64_binomial_plugin_mc_standard_error"),continuous_exit_probability:null,calibration:"not_evaluated"}};
}
function stochasticReport(id,bars,target,cfg,eligible=false){
 const s=extractSample(bars,target,cfg);if(s.state!=="pass")return s;
 if(!eligible||s.evidence.coverage!=="full"||s.evidence.value_scope!=="covered_market_interval")return bad("VERIFIED_MODEL_CONTEXT_REQUIRED");
 if(id==="T-0012")return bayesSign(s,cfg);
 const ou=ouFit(s,cfg);
 if(id==="T-0022"){
  if(ou.state!=="pass")return {state:ou.state,reason:"OU_PREREQUISITE_"+ou.reason,evidence:ou.evidence?{ou:ou.evidence,exit:null}:null};
  const exit=sampledExit(ou,cfg);return {state:exit.state,reason:exit.reason,evidence:{ou:ou.evidence,exit:exit.evidence}};
 }
 return ou;
}
export {ouFit,bayesSign,sampledExit,stochasticReport};
