// Public teaching model. No account data or real market feed.
import {parseDecimal, sub, add, div, rationalValue} from "../app/arithmetic.mjs";

export const STEP = 5, LAST = 180;
export const defaults = Object.freeze({minutes:3, size:200, fee:20, risk:1500, daily:4000});
export const symbols = [
  ["S01","青葉テクノ",562,550,"trend"],
  ["S02","白波電工",1284,1295,"rebound"],
  ["S03","東雲製作所",378,368,"wide"],
  ["S04","若葉通信",923,925,"flat"],
  ["S05","白樺物流",2150,2150,"gap"]
].map(([code,name,base,previous,kind])=>({code,name,base,previous,kind}));
export const rules = {
  trend:{label:"上昇追随",take:6,stop:4,refs:["T-0010","T-0015","T-0038"]},
  rebound:{label:"押し目反発",take:4,stop:3,refs:["T-0009","T-0015","T-0038"]}
};
export function settings(input) {
  const {minutes,size,fee,risk,daily}=input;
  if(![1,3,5].includes(minutes)||![100,200,300,500].includes(size)||
    ![fee,risk,daily].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=1000000))
    throw Error("数量・時間、または金額の指定を確認してください。");
  return {minutes,size,fee,risk,daily};
}
export function bookStats(bid,ask,bidQty,askQty) {
  if(![bid,ask].every(x=>Number.isFinite(x)&&x>0&&x<1e9)||bid>=ask||
     ![bidQty,askQty].every(x=>Number.isSafeInteger(x)&&x>0))return null;
  const b=parseDecimal(String(bidQty)),a=parseDecimal(String(askQty));
  return {spread:Number(rationalValue(sub(parseDecimal(String(ask)),parseDecimal(String(bid)))).decimal),
    qi:Number(rationalValue(div(sub(b,a),add(b,a))).decimal)};
}
function random(seed){
  let x=seed>>>0;
  return ()=>((x=(Math.imul(x,1664525)+1013904223)>>>0)/4294967296);
}
// A scenario starts with a 60 s warm-up. The next price is never used by the signal.
export function generate(s,seed=31,count=LAST) {
  const rand=random(seed+Number(s.code.slice(1))*9973);
  const path=[];
  let volume=0,turnover=0,price=s.base;
  for(let i=-12;i<=count;i++) {
    const trend=s.kind==="trend",dip=s.kind==="rebound",wide=s.kind==="wide";
    if(i<=0) {
      price=s.base+(trend?Math.floor(i/2):dip?(i < -6 ? 8:Math.floor(i/3)):0);
    } else {
      const phase=Math.sin((i+seed%9)/9);
      const drift=(trend?.13:dip?.075:0)+.20*phase;
      const u=rand();
      price+=u<.26-drift/2?-1:u>.74-drift/2?1:0;
    }
    const spread=wide?3:1;
    const missing=s.kind==="gap" && i<14;
    const bid=price-(i>0 && rand()<.32?1:0),ask=bid+spread;
    const bidQty=(i<=0?(trend||dip?18:9):5+Math.floor(rand()*18))*100;
    const askQty=(i<=0?(trend||dip?9:10):3+Math.floor(rand()*12))*100;
    const qty=i<=0?300:100*(1+Math.floor(rand()*6));
    volume+=qty;turnover+=price*qty;
    path.push({code:s.code,i,price,volume,vwap:turnover/volume,
      bid:missing?null:bid,ask:missing?null:ask,bidQty:missing?null:bidQty,
      askQty:missing?null:askQty,delta:i>=0?price-path.at(-6).price:null});
  }
  return path.slice(12);
}
export function inspect(q){
  const book=bookStats(q.bid,q.ask,q.bidQty,q.askQty);
  if(!book||![q.price,q.delta,q.vwap].every(Number.isFinite)||q.vwap<=0||q.price<=0)
    return {state:"missing",reason:"板または価格の観測が不足しています。"};
  if(book.spread>1)return {state:"skip",reason:"売買の気配差が1円を超えています。"};
  const trend=q.price>q.vwap && q.delta>=2, dip=q.price<=q.vwap-2 && q.delta>=1;
  if(!trend&&!dip)return {state:"wait",reason:"直近30秒の上昇幅とVWAPの条件を待っています。"};
  if(book.qi<.2)return {state:"wait",reason:"買い板の数量優位が基準の20%に届いていません。"};
  return {state:"signal",rule:trend?"trend":"rebound",
    reason:trend?"VWAPを上回り、直近30秒で2円以上上昇。":"VWAPを2円以上下回る位置で、直近30秒に1円以上反発。"};
}
export function levels(q,rule,cfg) {
  const r=rules[rule];
  return {entry:q.ask,target:q.ask+r.take,stop:q.ask-r.stop,
    loss:r.stop*cfg.size+cfg.fee*cfg.size/100,
    deadline:q.i+cfg.minutes*60/STEP};
}
export function exitReason(p,q) {
  if(q.code!==p.code||q.i<=p.opened||!bookStats(q.bid,q.ask,q.bidQty,q.askQty))return null;
  if(q.bid>=p.target)return "利確";
  if(q.bid<=p.stop)return "損切り";
  return q.i>=p.deadline?"期限":"";
}
export function pnl(p,bid,qty=p.left) {
  return (bid-p.entry)*qty-p.fee*qty/100;
}
function makePosition(q,rule,cfg) {
  return {...levels(q,rule,cfg),code:q.code,rule,opened:q.i,left:cfg.size,fee:cfg.fee,pending:""};
}
// One opportunity per independent artificial path. No extrapolation to market data.
export function sample(path,cfg) {
  const first=path[0],r=inspect(first);
  if(r.state!=="signal")return null;
  if(first.askQty<cfg.size)return {rule:r.rule,reason:"未約定",net:0};
  const p=makePosition(first,r.rule,cfg);
  let net=0;
  for(const q of path.slice(1)){
    if(q.i>p.deadline)break;
    const reason=exitReason(p,q);
    if(reason===null)return {rule:r.rule,reason:"不明",net:null};
    p.pending ||= reason;
    if(p.pending){
      const qty=Math.min(p.left,Math.floor(q.bidQty/100)*100);
      net+=pnl(p,q.bid,qty);
      p.left-=qty;
      if(!p.left)return {rule:r.rule,reason:p.pending,net};
    }
  }
  return {rule:r.rule,reason:"不明",net:null};
}
export function summarize(rows) {
  const n=rows.length,known=rows.filter(x=>Number.isFinite(x.net));
  const count=k=>rows.filter(x=>x.reason===k).length;
  const filled=count("利確")+count("損切り")+count("期限");
  const mean=n&&known.length===n?known.reduce((a,b)=>a+b.net,0)/n:null;
  const se=mean!==null&&n>1?Math.sqrt(known.reduce((a,r)=>a+(r.net-mean)**2,0)/(n-1)/n):null;
  return {n,filled,mean,se,take:count("利確"),stop:count("損切り"),timeout:count("期限"),
    missed:count("未約定"),unknown:count("不明")};
}
export function experiment(input) {
  const cfg=settings(input);
  const stats={};
  for(const s of symbols.slice(0,2)){
    const rows=Array.from({length:120},(_,i)=>sample(generate(s,10000+7919*i,60),cfg));
    stats[s.kind]=summarize(rows);
  }
  return stats;
}
export function account(){
  return {positions:new Map(),sales:[],realized:0,used:new Map()};
}
export function decide(q,cfg,stats,a) {
  if(a.positions.has(q.code))return {state:"held",reason:"模擬保有を管理しています。"};
  const r=inspect(q);
  if(r.state!=="signal")return r;
  const plan=levels(q,r.rule,cfg),e=stats[r.rule];
  const skip=reason=>({...r,plan,state:"skip",reason});
  if(a.used.get(q.code)===q.i)return skip("同一時点での再購入はできません。");
  if(q.askQty<cfg.size)return skip("最良売気配の数量が不足しています。");
  if(plan.deadline>LAST)return skip("再生終了までに保有期限を確保できません。");
  if(plan.loss>cfg.risk)return skip("1取引の想定損失が上限を超えます。");
  const reserved=[...a.positions.values()].reduce((sum,p)=>sum+(p.entry-p.stop)*p.left+p.fee*p.left/100,0);
  if(reserved+plan.loss>cfg.daily+Math.min(0,a.realized))return skip("本日の残りの損失枠が不足しています。");
  if(!Number.isFinite(e?.mean)||!Number.isFinite(e?.se))return {...r,plan,state:"missing",reason:"損益を集計できません。"};
  if(e.mean-2*e.se<=0)return skip("模擬平均から標準誤差の2倍を引くと、見送りの0円以下です。");
  return {...r,plan,state:"ready"};
}
export function enter(a,q,cfg,stats) {
  const d=decide(q,cfg,stats,a);
  if(d.state!=="ready")return false;
  a.positions.set(q.code,makePosition(q,d.rule,cfg));
  a.used.set(q.code,q.i);
  return true;
}
export function settle(a,q,manual=0){
  const p=a.positions.get(q.code);
  if(!p||a.used.get(q.code)===q.i)return null;
  const reason=exitReason(p,q);
  if(reason===null)return null;
  p.pending ||= reason;
  if(!p.pending&&(!Number.isSafeInteger(manual)||manual<=0||manual%100!==0))return null;
  const qty=Math.min(p.pending?p.left:manual,p.left,Math.floor(q.bidQty/100)*100);
  if(qty<=0)return null;
  const net=pnl(p,q.bid,qty);
  const item={code:p.code,entry:p.entry,exit:q.bid,i:q.i,qty,net,reason:p.pending||"手動"};
  a.realized+=net;
  a.sales.unshift(item);
  a.used.set(q.code,q.i);
  p.left-=qty;
  if(!p.left)a.positions.delete(p.code);
  return item;
}
