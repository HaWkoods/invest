import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {STEP,LAST,defaults,symbols,bookStats,settings,generate,experiment,account,decide,enter,settle,inspect,sample,summarize,pnl} from "../docs/desk/model.mjs";

const cfg=defaults,stats=experiment(cfg),path=generate(symbols[0]),q=path[0];
const next=(i,bid,bidQty=q.bidQty)=>({...q,i,bid,ask:bid+1,bidQty});
const start=()=>{const a=account();assert.equal(enter(a,q,cfg,stats),true);return a};

test("最良板の向き、欠測、交差、十進の差",()=>{
  assert.deepEqual(bookStats(10.1,10.2,300,100),{spread:.1,qi:.5});
  for(const pair of [[3,2,1,1],[2,2,1,1],[null,3,1,1],[2,3,0,1],[2,3,1,null]])assert.equal(bookStats(...pair),null);
});
test("開始時の判定と未来経路の独立性",()=>{
  assert.deepEqual(symbols.map(s=>decide(generate(s)[0],cfg,stats,account()).state),
    ["ready","ready","skip","wait","missing"]);
  assert.equal(inspect({...q,vwap:null}).state,"missing");
  assert.deepEqual(generate(symbols[0],31,3),path.slice(0,4));
  assert.equal(decide({...q,i:LAST-1},cfg,stats,account()).state,"skip");
  assert.equal(inspect({...q,delta:null}).state,"missing");
});
test("見送りと費用・標本不足",()=>{
  const expensive={...cfg,fee:500,risk:5000},other=experiment(expensive);
  assert.ok(Math.abs(stats.trend.mean-other.trend.mean-960)<1e-8);
  assert.equal(decide(q,expensive,other,account()).state,"skip");
  assert.equal(decide(q,cfg,{},account()).state,"missing");
  assert.equal(decide({...q,askQty:100},cfg,stats,account()).state,"skip");
  assert.throws(()=>settings({...cfg,size:0}));
  assert.throws(()=>settings({...cfg,risk:NaN}));
  assert.throws(()=>settings({...cfg,fee:-10}));
});
test("損失上限・保有分の予約と二重約定",()=>{
  const a=start();
  assert.equal(enter(a,q,cfg,stats),false);
  assert.equal(enter(a,generate(symbols[1])[0],{...cfg,daily:1300},stats),false);
  assert.equal(enter(account(),q,{...cfg,risk:839},stats),false);
  assert.equal(settle(a,q,100),null);
  assert.equal(settle(a,next(1,q.ask+1),100).net,80);
  assert.equal(settle(a,next(1,q.ask+1),100),null);
  assert.equal(a.positions.get(q.code).left,100);
  assert.equal(settle(a,next(2,q.ask+4),100).net,380);
  assert.equal(a.realized,460);assert.equal(a.positions.size,0);
  assert.equal(enter(a,next(2,q.ask+4),cfg,stats),false);
});
test("閾値通過時の不足分を次の気配で決済、実際の価格差で評価",()=>{
  const a=start();
  assert.equal(settle(a,next(1,q.ask-8,100)).net,-820);
  assert.equal(a.positions.get(q.code).pending,"損切り");
  assert.equal(settle(a,next(2,q.ask+1)).reason,"損切り");
  assert.equal(a.realized,-740);
  assert.equal(decide(next(3,q.ask+2),{...cfg,daily:1400},stats,a).state,"skip");
  assert.equal(settle(start(),next(1,q.ask+8)).net,1560);
});
test("期限・同時到達・欠測を分離。売買気配差は一度だけ計上",()=>{
  const i=cfg.minutes*60/STEP;
  assert.equal(settle(start(),next(i,q.ask-1)).reason,"期限");
  assert.equal(settle(start(),next(i,q.ask+6)).reason,"利確");
  assert.equal(settle(start(),{...next(i,q.ask-1),bid:null}),null);
  assert.equal(pnl(start().positions.get(q.code),q.bid),-240);
  assert.equal(sample([q],cfg).net,null);
  assert.equal(sample([q,next(1,q.ask+6),next(2,q.ask-4)],cfg).reason,"利確");
  assert.equal(sample([q,next(1,q.ask-4),next(2,q.ask+6)],cfg).reason,"損切り");
  assert.equal(sample([{...q,askQty:100}],cfg).reason,"未約定");
  assert.equal(summarize([{net:0,reason:"未約定"},{net:null,reason:"不明"}]).mean,null);
});
test("設定ごとの再現性、集計分母、純損益の一致",()=>{
  assert.deepEqual(experiment(cfg),stats);
  for(const minutes of [1,3,5])for(const size of [100,200,300,500]){
    const c={...cfg,minutes,size};
    for(const r of Object.values(experiment(c))){
      assert.equal(r.n,120);assert.equal(r.take+r.stop+r.timeout,r.filled);
      assert.equal(r.filled+r.missed+r.unknown,r.n);
    }
    const a=account(),st=experiment(c);
    if(enter(a,q,c,st)){
      for(const x of path)settle(a,x);
      assert.equal(a.realized,sample(path,c).net);
    }
  }
});
test("公開デモの静的な境界とDOM参照",()=>{
  const read=f=>readFileSync(new URL("../docs/desk/"+f,import.meta.url),"utf8");
  const html=read("index.html"),code=read("desk.mjs"),ids=[...html.matchAll(/ id="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(ids.length,new Set(ids).size);
  for(const m of code.matchAll(/(?:\$|text)\("([\w-]+)"(?=[,)])/g))assert.ok(ids.includes(m[1]),m[1]);
  assert.match(html,/connect-src 'none'/);
  assert.doesNotMatch(code+read("model.mjs"),/WebSocket|fetch\(|XMLHttpRequest|localStorage|indexedDB|sendBeacon|kabusapi/i);
});

test("複数の出典にAPIが混じる場合も共有用データを作らない",async()=>{
  const {createStrategyExport}=await import("../docs/app/strategy-export.mjs");
  assert.throws(()=>createStrategyExport({sources:[{kind:"csv"},{kind:"api"}]},{}),/API_SOURCE_EXPORT_DISABLED/);
});
