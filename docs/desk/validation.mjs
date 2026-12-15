// Whole-day, chronological comparison of fixed cash-equity hypotheses.
// This module has no I/O. Results never enter a market-observation packet.
import {checkSignal, scenario, shiftPrice, rules} from "./screen.mjs";

export const header = "date,time,code,grid,price,vwap,bid,ask,bidQty,askQty";
export const policies = ["trend", "rebound"].flatMap(rule =>
  [1, 3, 5].map(minutes => ({rule, minutes, label: rules[rule].label + " " + minutes + "分"})));
export const baseline = {rule:"none", minutes:0, label:"見送り"};
export const all = [...policies, baseline];
export const defaults = Object.freeze({size:200, fee:20, risk:1500, daily:4000, capital:500000});
export const outcomes = ["利確", "損切", "期限"];
export const limits = Object.freeze({rows:204000, bytes:24*1024*1024, days:20, observations:68});
const iso = t => new Date(t).toISOString().slice(0,10);
const clock = t => new Date(t*1000).toISOString().slice(11,19);
// JPX calendar for cash equities. See docs/strategy-review.md for scope and sources.
const holidays = new Set(("01-01 01-02 01-03 01-12 02-11 02-23 03-20 04-29 05-03 05-04 "+
  "05-05 05-06 07-20 08-11 09-21 09-22 09-23 10-12 11-03 11-23 12-31").split(" "));
function isSession(date) {
  if (!/^2026-\d\d-\d\d$/.test(date) || holidays.has(date.slice(5))) return false;
  const dt = Date.parse(date+"T00:00:00Z");
  return Number.isFinite(dt) && iso(dt)===date && ![0,6].includes(new Date(dt).getUTCDay());
}

// Distinct 5-second snapshots, with a shared daily drift. Both hypotheses see all windows.
export function fixture() {
  let seed = 91371;
  const random = () => ((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
  const out = [];
  for (let day=0, iDate=1; day<60; iDate++) {
    const date = iso(Date.UTC(2026,5,iDate));
    if (!isSession(date)) continue;
    day++;
    const regime = (random()-.5)*.26;
    for (let k=0; k<16; k++) {
      const path=[], trend=k%2===0, start=550+Math.floor(random()*200);
      let price=start;
      const drift=regime+(trend ? .09 : .025);
      for (let i=0; i<limits.observations; i++) {
        if (i<=6) price=start+Math.floor(i/2);
        else {
          const x=random();
          price += x<.32-drift/2 ? -1 : x>.68-drift/2 ? 1 : 0;
        }
        const bid=price-(i>6 && random()<.35 ? 1 : 0);
        path.push({date,time:clock(9*3600+k*420+i*5),code:"S01",grid:"demo",price,
          vwap:start+(trend?1:6),bid,ask:bid+1,bidQty:i===6?900:500+100*Math.floor(6*random()),
          askQty:i===6?(random()<.15?800:500):100+100*Math.floor(9*random())});
      }
      out.push(path);
    }
  }
  return out;
}

// The only exportable source is generated here, never taken from a user file.
export function exampleCSV() {
  const keys = header.split(",");
  return [header, ...fixture().flatMap(p=>p.map(x=>keys.map(k=>x[k]).join(",")))].join("\r\n")+"\r\n";
}

// A separate research snapshot format. Never re-order, bridge gaps or infer ticks.
export function parseHistory(input) {
  if (typeof input!=="string" || input.length>limits.bytes) throw Error("24 MiB 以下のCSVを選んでください。");
  const lines=input.replace(/^\uFEFF/,"").replace(/\r?\n$/,"").split(/\r?\n/,limits.rows+2);
  if (lines.shift()!==header) throw Error("1行目の列名・順序が違います。専用CSVの見本を確認してください。");
  if (!lines.length || lines.length>limits.rows) throw Error("データは1〜204,000行にしてください。");
  const paths=[];
  let last="", seconds=-1, path, demo;
  for (const [i,row] of lines.entries()) {
    const fail = msg => {throw Error((i+2)+"行目　"+msg)};
    if (row.length>200) fail("行が長すぎます。");
    const fields=row.split(","), [date,time,code,grid,...nums]=fields;
    if (fields.length!==10) fail("列数が10列ではありません。");
    if (i===0) demo=grid==="demo";
    if (demo ? !(grid==="demo" && code==="S01") :
      !(/^[0-9][0-9A-Z][0-9][0-9A-Z]$/.test(code) && ["fine","standard"].includes(grid)))
      fail("銘柄コードまたは呼値区分を確認してください。架空例の混在はできません。");
    if ((i===0 || date!==last) && !isSession(date)) fail("対象は2026年の東証営業日です。");
    const [h,m,s]=time.split(":").map(Number), t=h*3600+m*60+s;
    if (!/^\d\d:\d\d:\d\d$/.test(time) || h>=24 || m>=60 || s>=60 || s%5 ||
        !((t>=32400 && t<41400)||(t>=45000 && t<55500)))
      fail("前場または後場のザラバ中、5秒刻みの時刻が必要です。");
    if (!nums.every((v,j)=> (j<4 ? /^\d+(\.\d+)?$/ : /^\d+$/).test(v) &&
        v.replace(".","").length<=15 && Number(v)>0 && Number(v)<1e9))
      fail("価格・VWAP・数量に欠測または不正な値があります。");
    const [price,vwap,bid,ask,bidQty,askQty]=nums.map(Number);
    if (bid>=ask || ![price,bid,ask].every(x=>shiftPrice(x,0,grid)!==null))
      fail("気配の交差または呼値の不一致があります。");
    if (date<last || (date===last && t<=seconds)) fail("時刻が重複または逆転しています。");
    if (i%limits.observations===0) {
      path=[];
      paths.push(path);
    } else if (date!==last || t!==seconds+5 || code!==path[0].code || grid!==path[0].grid)
      fail("68行の途中に時刻の断絶、銘柄または呼値区分の変更があります。");
    path.push({date,time,code,grid,price,vwap,bid,ask,bidQty,askQty});
    last=date;
    seconds=t;
  }
  if (path.length!==limits.observations) throw Error("末尾の区間が68行未満です。補間せずに停止しました。");
  return paths;
}

export function checkConfig(cfg) {
  if (!cfg || ![100,200,300,500].includes(cfg.size) ||
      ![cfg.fee,cfg.risk,cfg.daily].every(n=>Number.isInteger(n) && n>=0 && n<=1000000) ||
      !Number.isInteger(cfg.capital) || cfg.capital<0 || cfg.capital>1e9)
    throw Error("数量、往復費用、損失上限、資金枠を確認してください。");
}

// Decision at +30 s, one fill attempt at +35 s. No future input to the signal.
export function replay(path, policy, cfg, available=cfg.daily, capital=cfg.capital) {
  const q={...path[6],base:path[0].price};
  const row={date:q.date,time:q.time,code:q.code};
  const event=(reason,detail="",net=0)=>({...row,reason,detail,net});
  const unknown=msg=>event("不明",msg,null);
  if (policy.rule==="none") return event("見送り","売買なし");
  const signal=checkSignal(q,q.grid);
  if (signal.state==="missing") return unknown(signal.reason);
  if (signal.rule!==policy.rule) return event("対象外",signal.rule?"別の仮説に一致":signal.reason);
  const p=scenario(q,policy.rule,q.grid,cfg);
  if (!p) return unknown("基準価格を設定できません。");
  Object.assign(row,{limit:p.entry,target:p.target,stop:p.stop});
  if (p.profit<=0) return event("制約","利幅が費用以下");
  if (p.capital>capital) return event("制約","資金枠が不足");
  if (p.loss>cfg.risk) return event("制約","1回の損失上限を超過");
  if (p.loss>available) return event("制約","当日の残り損失枠が不足");
  if (Math.min(q.bidQty,q.askQty)<cfg.size) return event("制約","最良気配の数量が不足");
  const fill=path[7];
  if (!fill) return unknown("買いの観測が不足");
  if (fill.ask>p.entry) return event("未約定","5秒後に指値を超過");
  if (fill.askQty<cfg.size) return event("未約定","5秒後の売り数量が不足");
  if (fill.bid<=p.stop) return event("未約定","5秒後に損切り水準へ到達し撤回");
  // Targets and stops stay at the levels specified before the fill.
  Object.assign(row,{entry:fill.ask,entryTime:fill.time,exits:[],fees:p.fees});
  const end=7+policy.minutes*12;
  let left=cfg.size, reason="", net=-p.fees;
  for (let j=8; j<=end; j++) {
    const x=path[j];
    if (!x) return unknown("決済までの観測が不足");
    if (!reason) {
      reason=x.bid>=p.target ? "利確" : x.bid<=p.stop ? "損切" : j===end ? "期限" : "";
      if (!reason) continue;
      Object.assign(row,{first:reason,triggerTime:x.time});
    }
    const qty=Math.min(left,Math.floor(x.bidQty/100)*100);
    if (qty===0) continue;
    row.exits.push({time:x.time,qty,price:x.bid});
    net+=(x.bid*10-fill.ask*10)*(qty/10);
    left-=qty;
    if (!left) return event(reason,row.exits.length>1?"分割決済":"全数決済",net);
  }
  return unknown("期限時に"+left+"株が未決済");
}

// Standard error of a pooled ratio using day-level score sums. Only positive
// denominator days count for a conditional proportion.
function daySE(groups,total,average) {
  const g=groups.length;
  if (g<2 || !total || average===null) return null;
  const squares=groups.reduce((a,d)=>a+(d.sum-d.n*average)**2,0);
  return Math.sqrt(g/(g-1)*squares)/total;
}

export function summarizePolicy(paths,policy,cfg) {
  let day="",loss=0,equity=0,peak=0,dd=0,streak=0,worst=0,wins=0,blocked=false;
  const rows=[],days=[],counts={利確:0,損切:0,期限:0,未約定:0,制約:0,対象外:0,見送り:0,不明:0,停止:0};
  for (const path of paths) {
    if (day!==path[0].date) {
      day=path[0].date;
      loss=0;
      days.push({date:day,n:0,sum:0,filled:0,利確:0,損切:0,期限:0});
    }
    // Each phase starts with the configured capital. Gains never expand the cap.
    const q=path[6];
    const r=blocked ? {date:day,time:q.time,code:q.code,reason:"停止",detail:"直前までの損益が不明",net:null}
      : replay(path,policy,cfg,cfg.daily-loss,cfg.capital+Math.min(0,equity));
    counts[r.reason]++;
    rows.push(r);
    const d=days.at(-1);
    d.n++;
    if (r.net===null) {blocked=true;continue}
    d.sum+=r.net;
    equity+=r.net;
    peak=Math.max(peak,equity);
    dd=Math.max(dd,peak-equity);
    if (r.entry!=null) {
      d.filled++;
      d[r.reason]++;
      loss+=Math.max(0,-r.net);
      if (r.net>0) wins++;
      streak=r.net<0 ? streak+1 : 0;
      worst=Math.max(streak,worst);
    }
  }
  const n=rows.length,g=days.length,settled=counts.利確+counts.損切+counts.期限;
  const filled=settled+rows.filter(r=>r.reason==="不明" && r.entry!=null).length;
  const attempted=filled+counts.未約定;
  const valid=n>0 && !counts.不明, mean=valid ? equity/n : null;
  const filledDays=days.filter(d=>d.filled>0);
  const se=valid ? daySE(days,n,mean) : null;
  const distribution=outcomes.map(reason=>{
    const rate=valid && filled ? counts[reason]/filled : null;
    const error=daySE(filledDays.map(d=>({n:d.filled,sum:d[reason]})),filled,rate);
    return {reason,count:counts[reason],rate,se:error};
  });
  const enough=valid && filled>=20 && filledDays.length>=10;
  const isBaseline=policy.rule==="none";
  return {policy,n,g,counts,rows,filled,settled,attempted,filledDays:filledDays.length,distribution,
    valid,enough,mean,se,dd:valid ? dd : null,worst:valid && filled ? worst : null,
    total:valid ? equity : null,perFill:valid && filled ? equity/filled : null,
    winRate:valid && filled ? wins/filled : null,fillRate:valid && attempted ? filled/attempted : null,
    score:enough ? mean-2*se : isBaseline && valid ? 0 : null};
}

// Probability estimates are fixed in the first period, and compared with
// out-of-period observations. No forecast for no-trade or unresolved paths.
export function calibration(train,sample) {
  if (!train.enough || !sample.enough || train===sample) return null;
  const predicted=train.distribution.map(x=>x.rate);
  const actual=sample.distribution.map(x=>x.rate);
  const gap=actual.map((v,k)=>v-predicted[k]);
  const brier=actual.reduce((sum,p,i)=>
    sum+p*predicted.reduce((s,q,j)=>s+(q-Number(i===j))**2,0),0);
  return {predicted,actual,gap,brier};
}

// Screen just once on the first period. Only this candidate goes to the
// second-period gate. Do not substitute a runner-up after seeing that period.
export function choose(train,validation) {
  const skip=policies.length;
  let candidate=null;
  for (const i of policies.keys()) {
    if (train[i].enough && (candidate===null || train[i].mean>train[candidate].mean)) candidate=i;
  }
  if (candidate===null) {
    const constrained=train.slice(0,skip).every(t=>t.valid && !t.attempted) &&
      train.some(t=>t.counts.制約);
    return {candidate,pick:constrained?skip:null,reason:constrained?"constraints":"insufficient"};
  }
  if (train[candidate].mean<=0) return {candidate,pick:skip,reason:"nonpositive"};
  const v=validation[candidate];
  if (!v.enough) return {candidate,pick:null,reason:"uncertain"};
  return v.score>0 ? {candidate,pick:candidate,reason:"selected"} : {candidate,pick:skip,reason:"cautious"};
}

export function review(paths,cfg=defaults) {
  checkConfig(cfg);
  const dates=[...new Set(paths.map(p=>p[0].date))];
  if (dates.length<limits.days) throw Error("検証には20営業日以上が必要です。現在は"+dates.length+"日分です。");
  const start=[0,.5,.75].map(f=>paths.findIndex(p=>p[0].date===dates[Math.floor(dates.length*f)]));
  const period=i=>{
    const slice=paths.slice(start[i],start[i+1]);
    return {from:slice[0][0].date,to:slice.at(-1)[0].date,results:all.map(p=>summarizePolicy(slice,p,cfg))};
  };
  const train=period(0),validation=period(1);
  const choice=choose(train.results,validation.results);
  return {periods:[train,validation,period(2)],dates,...choice};
}
