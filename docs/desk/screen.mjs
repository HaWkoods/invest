// Pure hypothesis checks. There is no probability model or calibration in this module.
export const rules=Object.freeze({
  trend:Object.freeze({label:"上昇追随",take:6,stop:4,refs:["T-0010","T-0015","T-0038"]}),
  rebound:Object.freeze({label:"押し目反発",take:4,stop:3,refs:["T-0009","T-0015","T-0038"]})
});
// Japan Exchange Group, 2026-12-15. Cash domestic stocks only.
// Each row is [inclusive ceiling in JPY, TOPIX500 step in 0.1 JPY, other step in 0.1 JPY].
const bands=[
  [1000,1,10],[3000,5,10],[5000,10,50],[10000,10,100],[30000,50,100],
  [50000,100,500],[100000,100,1000],[300000,500,1000],[500000,1000,5000],
  [1000000,1000,10000],[3000000,5000,10000],[5000000,10000,50000],
  [10000000,10000,100000],[30000000,50000,100000],[50000000,100000,500000],
  [Infinity,100000,1000000]
];
function quantum(p,grid){
  if(grid==="demo")return 10;
  const band=bands.find(b=>p<=b[0]*10);
  return grid==="fine"?band[1]:grid==="standard"?band[2]:null;
}
export function shiftPrice(price,ticks,grid){
  if(!Number.isFinite(price)||price<=0||price>=1e10||!Number.isInteger(ticks)||Math.abs(ticks)>100)return null;
  let p=price*10;
  const step=quantum(p,grid);
  if(!step||!Number.isSafeInteger(p)||p%step!==0)return null;
  // The price immediately above a boundary uses the next band's tick.
  for(let i=0;i<Math.abs(ticks);i++){
    p+=ticks>0?quantum(p+1,grid):-quantum(p,grid);
    if(p<=0||p>=1e11)return null;
  }
  return p/10;
}
export function checkSignal(q,grid){
  const missing=reason=>({state:"missing",reason,checks:[]});
  if(!q||![q.bidQty,q.askQty].every(n=>Number.isSafeInteger(n)&&n>0&&n<=Number.MAX_SAFE_INTEGER/4)
    ||!(q.bid<q.ask)||![q.vwap,q.price,q.base,q.bid,q.ask].every(n=>Number.isFinite(n)&&n>0&&n<1e10))
    return missing("板・現値・30秒前の価格・VWAPのいずれかが不足しています。");
  if(![q.bid,q.ask,q.price,q.base].every(n=>shiftPrice(n,0,grid)!==null))
    return missing("選択した呼値と価格が一致しません。銘柄区分を確認してください。");
  const up=n=>{const x=shiftPrice(q.base,n,grid);return x!==null&&q.price>=x};
  const v=shiftPrice(q.price,2,grid);
  const one=shiftPrice(q.bid,1,grid)===q.ask;
  const qi=(q.bidQty-q.askQty)/(q.bidQty+q.askQty),enough=2*q.bidQty>=3*q.askQty;
  const trend=q.price>q.vwap, rebound=v!==null&&v<=q.vwap;
  const checks=[
    {label:"気配差",value:(q.ask*10-q.bid*10)/10,unit:"円",trend:one,rebound:one,requirements:["1刻み","1刻み"]},
    {label:"板の偏り",value:qi*100,unit:"%",trend:enough,rebound:enough,requirements:["20%以上","20%以上"]},
    {label:"現値 − VWAP",value:q.price-q.vwap,unit:"円",trend,rebound,requirements:["プラス","2刻み以上下"]},
    {label:"30秒変化",value:(q.price*10-q.base*10)/10,unit:"円",trend:up(2),rebound:up(1),requirements:["2刻み以上上昇","1刻み以上上昇"]}
  ];
  if(!one)return {state:"skip",reason:"売買の気配差が1刻みを超えています。",checks};
  if(!enough)return {state:"wait",reason:"買い板の数量優位が基準の20%に届いていません。",checks};
  for(const rule of ["trend","rebound"]){
    if(checks.every(c=>c[rule]))return {state:"signal",checks,rule,
      reason:rule==="trend"?"VWAPを上回り、直近30秒で2刻み以上上昇。":"VWAPより2刻み以上低い位置で、直近30秒に1刻み以上反発。"};
  }
  return {state:"wait",checks,reason:trend?"VWAPを上回っています。30秒で2刻みの上昇を待ちます。":
    rebound?"VWAPより2刻み以上低い位置です。30秒で1刻みの反発を待ちます。":"現値とVWAPの位置関係がどちらの条件にも該当しません。"};
}
// Counterfactual exits exactly at the two levels. Spread is implicit in the execution prices.
export function scenario(q,rule,grid,cfg){
  if(!Object.hasOwn(rules,rule)||!cfg||!Number.isSafeInteger(cfg.size)||cfg.size<100||cfg.size>1000000||
      cfg.size%100||!Number.isSafeInteger(cfg.fee)||cfg.fee<0||cfg.fee>1000000)return null;
  const r=rules[rule],entry=q.ask,target=shiftPrice(entry,r.take,grid),stop=shiftPrice(entry,-r.stop,grid);
  if(stop===null||target===null||shiftPrice(q.bid,0,grid)===null||q.bid>=entry)return null;
  const fees=cfg.fee*(cfg.size/100);
  const gross=x=>(x*10-entry*10)*(cfg.size/10);
  const capital=entry*10*(cfg.size/10)+fees;
  if(!Number.isSafeInteger(capital))return null;
  return {entry,target,stop,capital,fees,profit:gross(target)-fees,loss:fees-gross(stop),
    immediate:q.bidQty>=cfg.size?gross(q.bid)-fees:null};
}
