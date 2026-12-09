import {rational,parseDecimal,rationalValue,fromRationalValue,add,sub,mul,div,compare,mean,abs,sum} from "./arithmetic.mjs";
const z=rational(0n),one=rational(1n),rv=rationalValue,R=fromRationalValue;
const int=n=>rational(BigInt(n)),sq=x=>mul(x,x),finite=x=>typeof x==="number"&&Number.isFinite(x);
const bad=(reason,state="unknown")=>({state,reason,evidence:null});
const validInt=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
// All samples are a fixed suffix ending at the requested bar; never skip missing bars or cross session boundaries.
function extractSample(bars,target,cfg){
 const n=cfg.statistics_window??60;
 if(!validInt(n,10,300)||!validInt(cfg.interval_seconds,1,86400))return bad("INVALID_STATISTICS_WINDOW","fail");
 if(!target)return bad("TARGET_ENDED_BAR_REQUIRED");
 const i=bars.indexOf(target),w=bars.slice(Math.max(0,i-n),i+1);
 if(w.length!==n+1)return bad("INSUFFICIENT_STATISTICS_HISTORY");
 if(w.some((b,j)=>b.elapsed!=="ended"||Date.parse(b.end)>Date.parse(cfg.analysis_as_of)||Date.parse(b.end)-Date.parse(b.start)!==cfg.interval_seconds*1000||b.fields.close.quality!=="defined"||j>0&&(b.segment_index!==w[j-1].segment_index||b.start!==w[j-1].end)))return bad("NONCONTIGUOUS_OR_UNDEFINED_SAMPLE");
 try{
  const prices=w.map(b=>parseDecimal(b.fields.close.value));
  if(prices.some(p=>p.n<=0n))return bad("NONPOSITIVE_PRICE","fail");
  const returns=prices.slice(1).map((p,j)=>sub(div(p,prices[j]),one));
  const full=w.every(b=>b.coverage==="full");
  return {state:"pass",reason:"CONTIGUOUS_SAMPLE",prices,returns,ends:w.slice(1).map(b=>b.end),evidence:{kind:"statistics_sample_v1",start:w[0].start,end:w.at(-1).end,bar_starts:w.map(b=>b.start),bar_count:w.length,return_count:n,series:"simple_return",coverage:full?"full":"unknown",value_scope:cfg.series_scope==="observed_rows"||!full?"observed_rows":"covered_market_interval"}};
 }catch{return bad("INVALID_SAMPLE")}
}
function autocorrelations(xs,lag){
 if(!validInt(lag,1,Math.min(30,xs.length-1)))throw Error("INVALID_LAG");
 const m=mean(xs),d=xs.map(x=>sub(x,m)),ss=sum(d.map(sq));
 if(ss.n===0n)return null;
 return Array.from({length:lag},(_,j)=>{const k=j+1;return div(sum(d.slice(k).map((v,i)=>mul(v,d[i]))),ss)});
}
function linearSlope(xs){
 if(xs.length<2)throw Error("INSUFFICIENT_SAMPLE");
 const t=xs.map((_,i)=>int(i)),mt=mean(t),mx=mean(xs),d=t.map(x=>sub(x,mt));
 return div(sum(d.map((v,i)=>mul(v,sub(xs[i],mx)))),sum(d.map(sq)));
}
function mse(xs){return mean(xs.map(sq))}
function ar1Fit(xs){
 if(xs.length<4)return null;
 const x=xs.slice(0,-1),y=xs.slice(1),mx=mean(x),my=mean(y),d=x.map(v=>sub(v,mx)),ss=sum(d.map(sq));
 if(ss.n===0n)return null;
 const phi=div(sum(d.map((v,i)=>mul(v,sub(y[i],my)))),ss),intercept=sub(my,mul(phi,mx));
 const residuals=y.map((v,i)=>sub(v,add(intercept,mul(phi,x[i]))));
 return {phi,intercept,residuals,variance:div(sum(residuals.map(sq)),int(residuals.length-2))};
}
function ar1Report(sample,split,lag){
 const {returns:xs,ends}=sample,train=xs.slice(0,split),hold=xs.slice(split),f=ar1Fit(train);
 if(!f)return {state:"unknown",reason:"AR1_SINGULAR_DESIGN"};
 const mu=mean(train),forecast=x=>add(f.intercept,mul(f.phi,x)),errors=hold.map((y,j)=>sub(y,forecast(xs[split+j-1]))),base=hold.map(y=>sub(y,mu));
 const acf=autocorrelations(f.residuals,Math.min(lag,f.residuals.length-1));
 return {state:"computed",method:"exact_ols_ar1_simple_return",train_count:train.length,holdout_count:hold.length,train_end:ends[split-1],holdout_end:ends.at(-1),phi:rv(f.phi),intercept:rv(f.intercept),residual_variance:rv(f.variance),stationary_coefficient:compare(abs(f.phi),one)<0,residual_acf:acf?acf.map(rv0=>rv(rv0)):null,holdout_mse:rv(mse(errors)),baseline_mse:rv(mse(base)),conditional_next:rv(forecast(xs.at(-1))),forecast_origin:ends.at(-1),validation:"not_evaluated",note:"retrospective one-step holdout uses preceding actual returns; fit frozen at train end; no historical availability at each origin certified; descriptive comparison only"};
}
// Finite, fixed grid Gaussian quasi-likelihood: deliberately not a claim of continuous MLE or calibrated forecast.
function garchReport(sample,split){
 const xs=sample.returns.map(x=>Number(x.n)/Number(x.d));
 if(xs.some(x=>!finite(x)))return {state:"unknown",reason:"NUMERIC_RANGE"};
 const train=xs.slice(0,split),mu=train.reduce((a,b)=>a+b,0)/train.length,e=xs.map(x=>x-mu),v=e.slice(0,split).reduce((a,b)=>a+b*b,0)/split;
 if(!(v>0&&finite(v)))return {state:"unknown",reason:"ZERO_OR_INVALID_VARIANCE"};
 const gridA=[0,0.05,0.1,0.2],gridB=[0,0.4,0.7,0.9,0.95];
 let best=null,count=0;
 for(const a of gridA)for(const b of gridB){
  if(a+b>=0.99)continue;
  const omega=v*(1-a-b),vs=[v];let loss=0;
  for(let i=0;i<split;i++){if(i)vs.push(omega+a*e[i-1]**2+b*vs[i-1]);loss+=Math.log(vs[i])+e[i]**2/vs[i]}
  if(!finite(loss)||vs.some(x=>!(x>0&&finite(x))))continue;
  count++;if(!best||loss<best.loss)best={a,b,omega,loss,last:vs.at(-1)};
 }
 if(!best)return {state:"unknown",reason:"NO_FINITE_GRID_FIT"};
 let variance=best.last,loss=0,baseline=0,standardized=[];
 for(let i=split;i<e.length;i++){
  variance=best.omega+best.a*e[i-1]**2+best.b*variance;
  if(!(variance>0&&finite(variance)))return {state:"unknown",reason:"NUMERIC_RANGE"};
  loss+=Math.log(variance)+e[i]**2/variance;baseline+=Math.log(v)+e[i]**2/v;standardized.push(e[i]/Math.sqrt(variance));
 }
 const next=best.omega+best.a*e.at(-1)**2+best.b*variance;
 if(![loss,baseline,next,mu].every(finite)||standardized.some(x=>!finite(x)))return {state:"unknown",reason:"NUMERIC_RANGE"};
 return {state:"computed",method:"binary64_targeted_variance_garch11_fixed_grid",error_bound:null,grid_alpha:gridA,grid_beta:gridB,finite_candidates:count,train_count:split,holdout_count:e.length-split,train_end:sample.ends[split-1],holdout_end:sample.ends.at(-1),mean:mu,omega:best.omega,alpha:best.a,beta:best.b,initial_variance:v,training_loss:best.loss/split,holdout_loss:loss/(e.length-split),constant_variance_holdout_loss:baseline/(e.length-split),next_variance:next,standardized_holdout_residuals:standardized,validation:"not_evaluated",note:"fixed grid and variance targeting; no convergence, parameter uncertainty or calibration claim"};
}
function cusumReport(sample,split,cfg){
 let k,h;try{k=parseDecimal(cfg.cusum_reference_multiplier??"0.5");h=parseDecimal(cfg.cusum_threshold_multiplier??"5");if(k.n<0n||h.n<=0n)return {state:"fail",reason:"INVALID_CUSUM_PARAMETERS"}}catch{return {state:"fail",reason:"INVALID_CUSUM_PARAMETERS"}}
 const train=sample.returns.slice(0,split),mu=mean(train),scale=mean(train.map(x=>abs(sub(x,mu))));
 if(scale.n===0n)return {state:"unknown",reason:"ZERO_REFERENCE_SCALE"};
 const allowance=mul(k,scale),threshold=mul(h,scale);let up=z,down=z,alarm=null;const path=[];
 for(let i=split;i<sample.returns.length;i++){
  const d=sub(sample.returns[i],mu),a=sub(add(up,d),allowance),b=sub(sub(down,d),allowance);up=a.n>0n?a:z;down=b.n>0n?b:z;
  path.push({end:sample.ends[i],up:rv(up),down:rv(down)});
  if(!alarm&&(compare(up,threshold)>=0||compare(down,threshold)>=0))alarm={end:sample.ends[i],direction:compare(up,threshold)>=0&&compare(down,threshold)>=0?"both":compare(up,threshold)>=0?"positive":"negative"};
 }
 return {state:"computed",method:"exact_two_sided_cusum_mean_absolute_deviation_scale",train_end:sample.ends[split-1],mean:rv(mu),scale:rv(scale),allowance:rv(allowance),threshold:rv(threshold),first_alarm:alarm,path,calibration:"not_evaluated"};
}
function statisticsReport(id,bars,target,cfg,modelEligible=false){
 const s=extractSample(bars,target,cfg);if(s.state!=="pass")return s;
 const lag=cfg.statistics_lag??5,split=cfg.statistics_train_count??Math.floor(s.returns.length*0.7);
 if(!validInt(lag,1,Math.min(30,s.returns.length-1)))return bad("INVALID_STATISTICS_LAG","fail");
 if(!validInt(split,8,s.returns.length-2))return bad("INVALID_TRAIN_SPLIT","fail");
 const xs=s.returns,acf=autocorrelations(xs,lag);
 const e={...s.evidence,lag,train_count:split,train_end:s.ends[split-1],holdout_count:xs.length-split,mean_return:rv(mean(xs)),autocorrelation:acf?.map(v=>rv(v))??null,price_slope:rv(linearSlope(s.prices)),return_series:xs.map(v=>rv(v))};
 // Exact Ljung-Box statistic, no reference-distribution p value or rejection claim.
 if(acf){const n=int(xs.length),q=sum(acf.map((v,i)=>div(sq(v),int(xs.length-i-1))));e.ljung_box_q=rv(mul(mul(n,add(n,int(2))),q))}else e.ljung_box_q=null;
 if(!modelEligible||s.evidence.coverage!=="full"||s.evidence.value_scope!=="covered_market_interval"){e.model={state:"unknown",reason:"VERIFIED_MODEL_CONTEXT_REQUIRED"};return {state:"pass",reason:"STATISTICAL_DESCRIPTIONS_COMPUTED",evidence:e}}
 if(id==="T-0013")e.model=ar1Report(s,split,lag);
 else if(id==="T-0014")e.model=garchReport(s,split);
 else if(id==="A-0002")e.model=cusumReport(s,split,cfg);
 else if(id==="T-0010")e.model={state:"computed",method:"exact_past_window_momentum",past_return:rv(sub(div(s.prices.at(-1),s.prices[0]),one)),predictive_test:"not_evaluated"};
 else if(id==="T-0008")e.model={state:"computed",method:"acf_and_ljung_box_statistic_only",null_test:"not_evaluated"};
 else e.model={state:"unknown",reason:"MULTIDAY_ALIGNED_SESSION_HISTORY_REQUIRED"};
 return {state:"pass",reason:"STATISTICAL_DESCRIPTIONS_COMPUTED",evidence:e};
}
// Explicit operational residual diagnostic, not a statistical significance test.
function ar1Gate(report,cfg){
 const m=report?.evidence?.model;
 if(m?.state!=="computed")return {fit:"unknown",diagnostics:"unknown",reason:m?.reason??"FIT_REQUIRED"};
 if(!m.stationary_coefficient)return {fit:"fail",diagnostics:"unknown",reason:"AR1_COEFFICIENT_OUTSIDE_UNIT_INTERVAL"};
 if(!m.residual_acf||m.residual_acf.length!==report.evidence.lag||R(m.residual_variance).n<=0n)return {fit:"unknown",diagnostics:"unknown",reason:"DEGENERATE_OR_INSUFFICIENT_RESIDUALS"};
 if(m.train_count<30||m.holdout_count<10)return {fit:"pass",diagnostics:"unknown",reason:"AR1_OPERATIONAL_SAMPLE_FLOOR"};
 if(cfg.ar1_diagnostic_max_abs_acf===undefined)return {fit:"pass",diagnostics:"unknown",reason:"EXPLICIT_DIAGNOSTIC_THRESHOLD_REQUIRED"};
 let limit;try{limit=parseDecimal(cfg.ar1_diagnostic_max_abs_acf);if(limit.n<0n||compare(limit,one)>0)throw Error()}catch{return {fit:"pass",diagnostics:"fail",reason:"INVALID_DIAGNOSTIC_THRESHOLD"}}
 const pass=m.residual_acf.every(v=>compare(abs(R(v)),limit)<=0);
 return {fit:"pass",diagnostics:pass?"pass":"fail",reason:pass?"OPERATIONAL_RESIDUAL_ACF_CHECK_PASSED":"RESIDUAL_ACF_LIMIT_EXCEEDED"};
}
export {ar1Gate,extractSample,autocorrelations,linearSlope,ar1Fit,ar1Report,garchReport,cusumReport,statisticsReport};
