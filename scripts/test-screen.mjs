import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {checkSignal,scenario,shiftPrice} from "../docs/desk/screen.mjs";
import {symbols,generate,inspect,bookStats,defaults,levels,decide,experiment,account} from "../docs/desk/model.mjs";
const book={bid:999.9,ask:1000,price:1000,base:999.8,bidQty:300,askQty:200,vwap:999.98};
const config={size:200,fee:20};
test("呼値表の全境界で上下が逆操作になり、低い側が境界を含む",()=>{
  const thresholds=[1000,3000,5000,10000,30000,50000,100000,300000,500000,1000000,3000000,5000000,10000000,30000000,50000000];
  for(const [grid,ticks] of [
    ["fine",[.1,.5,1,1,5,10,10,50,100,100,500,1000,1000,5000,10000,10000]],
    ["standard",[1,1,5,10,10,50,100,100,500,1000,1000,5000,10000,10000,50000,100000]]
  ])for(const [i,p] of thresholds.entries()){
    const below=p-ticks[i],above=p+ticks[i+1];
    assert.equal(shiftPrice(p,-1,grid),below);
    assert.equal(shiftPrice(p,1,grid),above);
    assert.equal(shiftPrice(above,-2,grid),below);
    assert.equal(shiftPrice(below,2,grid),above);
    assert.equal(shiftPrice(shiftPrice(p,6,grid),-6,grid),p);
  }
  assert.equal(shiftPrice(0.1,-1,"fine"),null);
  assert.equal(shiftPrice(3001,1,"standard"),null);
  assert.equal(shiftPrice(1001.1,0,"fine"),null);
  assert.equal(shiftPrice(1000,1,"unknown"),null);
});
test("仮説の全条件、20%ちょうど、VWAPと現在値の一致",()=>{
  const a=checkSignal(book,"fine");
  assert.equal(a.rule,"trend");assert.equal(a.checks.length,4);assert.ok(a.checks.every(r=>r.trend));
  assert.equal(checkSignal({...book,bidQty:299},"fine").state,"wait");
  assert.equal(checkSignal({...book,vwap:1000},"fine").state,"wait");
  assert.equal(checkSignal({...book,vwap:1001,base:999.9},"fine").rule,"rebound");
  assert.equal(checkSignal({...book,vwap:1000.99,base:999.9},"fine").state,"wait");
  assert.equal(checkSignal({...book,ask:1000.5},"fine").state,"skip");
  assert.equal(checkSignal({...book,ask:999.9},"fine").state,"missing");
  assert.equal(checkSignal(book,"standard").state,"missing");
  for(const k of Object.keys(book))assert.equal(checkSignal({...book,[k]:null},"fine").state,"missing");
});
test("境界をまたぐ損益は全刻みを積算。費用と気配差を一度ずつ反映",()=>{
  assert.deepEqual(scenario(book,"trend","fine",config),
    {entry:1000,target:1003,stop:999.6,capital:200040,fees:40,profit:560,loss:120,immediate:-60});
  assert.equal(scenario({...book,bidQty:100},"trend","fine",config).immediate,null);
  assert.equal(scenario(book,"trend","fine",{...config,size:150}),null);
  assert.equal(scenario({...book,ask:.4,bid:.3},"trend","fine",config),null);
});
test("5銘柄・全時点で旧版の有理数による気配差・数量不均衡と整合",()=>{
  for(const s of symbols)for(const q of generate(s)){
    const b=bookStats(q.bid,q.ask,q.bidQty,q.askQty);
    const r=inspect(q);
    if(!b){assert.equal(r.state,"missing");continue}
    assert.equal(r.checks[0].value,b.spread);
    assert.ok(Math.abs(r.checks[1].value/100-b.qi)<1e-9);
    const old=b.spread>1?"skip":b.qi<.2?"wait":(q.price>q.vwap&&q.delta>=2)||(q.price<=q.vwap-2&&q.delta>=1)?"signal":"wait";
    assert.equal(r.state,old);
    if(old==="signal"){
      const p=levels(q,r.rule,defaults);
      assert.equal(p.loss,(q.ask-p.stop)*defaults.size+defaults.fee*2);
      assert.equal(p.profit,(p.target-q.ask)*defaults.size-defaults.fee*2);
    }
  }
});
test("費用が利幅と等しい場合は見送り。公開機能はローカル計算のみ",()=>{
  const cfg={...defaults,fee:600,risk:10000};
  const d=decide(generate(symbols[0])[0],cfg,experiment(cfg),account());
  assert.equal(d.state,"skip");assert.match(d.reason,/回収/);
  const source=readFileSync(new URL("../docs/desk/screen.mjs",import.meta.url),"utf8");
  assert.doesNotMatch(source,/WebSocket|fetch\(|XMLHttpRequest|localStorage|sessionStorage|indexedDB|sendBeacon|kabusapi/i);
});
