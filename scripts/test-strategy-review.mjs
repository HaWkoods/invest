import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {header,defaults,policies,baseline,fixture,exampleCSV,parseHistory,review,choose,
  replay,calibration,summarizePolicy,checkConfig,limits} from "../docs/desk/validation.mjs";

const trend=policies[0], rebound=policies[3];
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-9,actual+" != "+expected);
const snapshots=fixture();
function path(date="2026-06-01",slot=0) {
  return snapshots[slot].map(({time},j)=>({date,time,code:"S01",grid:"demo",price:j?100:98,
    vwap:99,bid:100,ask:101,bidQty:600,askQty:400}));
}
function result(price,date,slot) {
  const p=path(date,slot);
  Object.assign(p[8],{bid:price,ask:price+1});
  return p;
}
const run=(p,cfg=defaults,policy=trend)=>replay(p,policy,cfg);
const csv=p=>[header,...p.map(x=>header.split(",").map(k=>x[k]).join(","))].join("\n");
test("架空の見本を再読込して全65,280行の値・順序と3期間の集計を再現",()=>{
  assert.equal(snapshots.length,960);
  const parsed=parseHistory("\uFEFF"+exampleCSV());
  assert.deepEqual(parsed,snapshots);
  const a=review(parsed), b=review(snapshots);
  assert.deepEqual(a,b);
  assert.deepEqual(a.periods.map(p=>[p.results[0].n,p.results[0].g]),[[480,30],[240,15],[240,15]]);
  assert.equal(a.candidate,2);
  assert.equal(a.pick,6);
  assert.equal(a.reason,"cautious");
  assert.equal(a.periods[2].results[2].total,32240);
  for (const {results} of a.periods) {
    assert.equal(results.length,7);
    for (const r of results) {
      assert.equal(r.n,results[0].n);
      assert.equal(Object.values(r.counts).reduce((x,y)=>x+y),r.n);
      assert.equal(r.rows.reduce((s,row)=>s+row.net,0),r.total);
      if (r.filled) close(r.distribution.reduce((s,d)=>s+d.rate,0),1);
      else assert.ok(r.distribution.every(d=>d.rate===null));
    }
  }
});
test("最終期間の全気配を変更しても候補選び・検証・選定結果は変わらない",()=>{
  const a=review(snapshots);
  const at=a.periods[2].from;
  const changed=snapshots.map(p=>p[0].date<at?p:p.map(x=>({...x,ask:x.bid+3})));
  const b=review(changed);
  assert.deepEqual([a.pick,a.candidate,a.reason],[b.pick,b.candidate,b.reason]);
  assert.deepEqual(a.periods.slice(0,2),b.periods.slice(0,2));
  assert.notEqual(a.periods[2].results[2].total,b.periods[2].results[2].total);
  assert.ok(a.periods[0].to<a.periods[1].from && a.periods[1].to<a.periods[2].from);
});
test("最初に観測した基準で分類。買いは5秒後、売りはさらに5秒後から",()=>{
  const p=result(107),gain=run(p);
  assert.deepEqual([gain.time,gain.entryTime,gain.triggerTime],["09:00:30","09:00:35","09:00:40"]);
  assert.deepEqual([gain.limit,gain.entry,gain.target,gain.stop,gain.fees,gain.net],[101,101,107,97,40,1160]);
  Object.assign(p[9],{bid:89,ask:90});
  assert.deepEqual(run(p),gain);
  assert.equal(run(result(95)).net,-1240);
  assert.equal(run(result(95)).reason,"損切");
  const r=path();
  r[6].vwap=103;
  assert.equal(run(r).reason,"対象外");
  Object.assign(r[8],{bid:105,ask:106});
  assert.equal(run(r,defaults,rebound).net,760);
});
test("買いの値段改善、指値超過、数量不足、急落時の撤回を区別",()=>{
  const p=result(107);
  Object.assign(p[7],{bid:99,ask:100});
  assert.deepEqual([run(p).target,run(p).net],[107,1360]);
  for (const patch of [{ask:102},{askQty:100},{bid:97}]) {
    const r=path();
    Object.assign(r[7],patch);
    const x=run(r);
    assert.equal(x.reason,"未約定");
    assert.equal(x.net,0);
    assert.equal(x.entry,undefined);
  }
});
test("損失・資金・数量と費用は買いを試す前に判定。等号の扱い",()=>{
  const p=path();
  for (const patch of [{risk:839},{daily:839},{capital:20239},{fee:600}]) {
    const r=run(p,{...defaults,...patch});
    assert.equal(r.reason,"制約");
    assert.equal(r.net,0);
  }
  assert.equal(run(p,{...defaults,risk:840,daily:840,capital:20240}).reason,"期限");
  p[6].askQty=100;
  assert.equal(run(p).reason,"制約");
  assert.equal(review(snapshots,{...defaults,risk:0}).reason,"constraints");
  for (const patch of [{size:150},{fee:-1},{risk:1.5},{daily:NaN},{capital:1e9+1}])
    assert.throws(()=>checkConfig({...defaults,...patch}));
});
test("100株単位で分割決済。先に触れた価格と実際の損益を区別",()=>{
  const p=result(107);
  p[8].bidQty=150;
  Object.assign(p[9],{bid:90,ask:91});
  const r=run(p);
  assert.equal(r.reason,"利確");
  assert.equal(r.net,-540);
  assert.deepEqual(r.exits.map(x=>[x.price,x.qty]),[[107,100],[90,100]]);
  const stats=summarizePolicy([p],trend,defaults);
  assert.equal(stats.winRate,0);
  assert.equal(stats.distribution[0].rate,1);
  assert.equal(stats.distribution[0].se,null);
});
test("期限の価格と同時到達、未決済残数と後続停止。観測不足をゼロ扱いしない",()=>{
  for (const policy of policies.slice(0,3)) {
    const p=path(),deadline=7+12*policy.minutes;
    assert.equal(run(p,defaults,policy).net,-240);
    assert.equal(run(p,defaults,policy).triggerTime,p[deadline].time);
    assert.equal(run(p.slice(0,deadline),defaults,policy).net,null);
    Object.assign(p[deadline],{bid:107,ask:108});
    assert.equal(run(p,defaults,policy).reason,"利確");
    p[deadline].bidQty=100;
    const r=summarizePolicy([p,path("2026-06-02")],policy,defaults);
    assert.equal(r.rows[0].net,null);
    assert.equal(r.rows[0].first,"利確");
    assert.equal(r.counts.停止,1);
    assert.equal(r.filled,1);
    for (const key of ["mean","se","dd","worst","total","winRate","score","fillRate"]) assert.equal(r[key],null);
    assert.ok(r.distribution.every(d=>d.rate===null));
  }
});
test("日次損失枠は利益で増えず、日替わりで復帰。資金枠は損失を反映",()=>{
  const paths=[result(107),result(97,undefined,1),result(107,undefined,2),result(107,"2026-06-02")];
  const r=summarizePolicy(paths,trend,{...defaults,daily:840});
  assert.deepEqual(r.rows.map(x=>x.reason),["利確","損切","制約","利確"]);
  assert.equal(r.dd,840);
  const depleted=summarizePolicy(paths.slice(1),trend,{...defaults,capital:20240});
  assert.deepEqual(depleted.rows.map(x=>x.reason),["損切","制約","制約"]);
});
test("対象外・未約定と成行きの損益を別集計。基準戦略には確率を表示しない",()=>{
  const miss=path(undefined,1),outside=path(undefined,2);
  miss[7].askQty=100;
  outside[6].ask=102;
  const input=[result(107),miss,outside,result(97,"2026-06-02"),path("2026-06-02",1)];
  const r=summarizePolicy(input,trend,defaults);
  assert.equal(r.filled,3);
  assert.equal(r.attempted,4);
  close(r.mean,16);
  close(r.perFill,80/3);
  close(r.fillRate,.75);
  close(r.winRate,1/3);
  assert.equal(r.worst,2);
  assert.equal(r.dd,1080);
  const s=summarizePolicy(input,baseline,defaults);
  assert.equal(s.mean,0);
  assert.equal(s.winRate,null);
  assert.equal(s.fillRate,null);
  assert.equal(s.counts.見送り,5);
});
test("日ごとの区間数が違うときの比率の標準誤差を手計算と照合",()=>{
  const r=summarizePolicy([result(107),result(107,undefined,1),result(97,"2026-06-02")],trend,defaults);
  close(r.mean,1480/3);
  close(r.se,8000/9);
  close(r.distribution[0].rate,2/3);
  close(r.distribution[0].se,4/9);
  assert.equal(r.score,null);
});
test("標本条件と見送りの境界。次点の好成績を見て選び直さない",()=>{
  const zero=policies.map(()=>({enough:false,valid:true,attempted:1,counts:{制約:0}}));
  const train=[{enough:true,mean:40},{enough:true,mean:35},...zero.slice(2)];
  const valid=[{enough:true,score:0},{enough:true,score:150},...zero.slice(2)];
  assert.equal(choose(train,valid).pick,6);
  valid[0].score=.01;
  assert.deepEqual(choose(train,valid),{candidate:0,pick:0,reason:"selected"});
  valid[0].enough=false;
  assert.equal(choose(train,valid).pick,null);
  assert.equal(choose(zero,valid).pick,null);
  const limited=review(snapshots.slice(0,20*16));
  assert.equal(limited.periods[1].results[0].enough,false);
  assert.throws(()=>review(snapshots.slice(0,19*16)),/20営業日/);
});
test("3分類のBrierスコアの両端と未検証を区別",()=>{
  const firm=rate=>({enough:true,distribution:rate.map(x=>({rate:x}))});
  const train=firm([1,0,0]);
  assert.equal(calibration(train,train),null);
  assert.equal(calibration(train,{enough:false}),null);
  assert.equal(calibration(train,firm([1,0,0])).brier,0);
  assert.equal(calibration(train,firm([0,1,0])).brier,2);
  close(calibration(firm([.5,.25,.25]),firm([1,0,0])).brier,.375);
});
test("時刻・日付・銘柄・価格・板・入力行数の不備ではCSV全体を止める",()=>{
  const p=path();
  const good=csv(p);
  const standard=good.replaceAll("S01,demo","123A,standard");
  assert.equal(parseHistory(standard)[0][0].grid,"standard");
  assert.equal(parseHistory(standard.replaceAll("standard","fine"))[0][0].code,"123A");
  for (const bad of [good.replace(header,"date,time"),csv(p.slice(1)),good+"\n\n",
    good.replace("09:00:05","09:00:00"),good.replace("09:00:05","09:00:15"),good.replace("09:00:00","09:00:01"),
    good.replace("09:00:00","11:30:00"),good.replace("09:00:00","15:25:00"),good.replace("09:00:00","09:00:60"),
    good.replace("2026-06-01",""),good.replaceAll("2026-06-01","2026-07-20"),good.replaceAll("2026-06-01","2026-06-06"),
    good.replaceAll("2026-06-01","2026-02-30"),good.replace("S01","1212"),standard.replace("123A","4567"),
    standard.replace("standard","other"),standard.replace("standard","fine"),standard.replace("123A,standard","S01,demo"),
    good.replace("100,101","101,101"),good.replace("600,400","600,0"),good.replace("600,400","6e2,400"),
    good.replace("600,400","10.5,400"),good.replace("100,101","100.1,101"),good.replace(",99,",",,"),
    good.replace(",99,",",99.99999999999999,"),good.replace("600,400","<img>,400"),
    header+"\n"+"\n".repeat(limits.rows+2)]) assert.throws(()=>parseHistory(bad));
});
test("ページのリンク、単一ID、通信・永続保存・HTML挿入がないことを確認",()=>{
  const source=file=>readFileSync(new URL("../docs/"+file,import.meta.url),"utf8");
  const html=source("desk/review.html"),js=source("desk/review.mjs");
  for(const file of ["index.html","desk/index.html","app/index.html"]) assert.match(source(file),/review\.html/);
  assert.match(html,/connect-src 'none'/);
  const ids=[...html.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(ids.length,new Set(ids).size);
  for (const [,id] of js.matchAll(/(?:text|\$)\("([^"]+)"/g)) assert.ok(ids.includes(id),id);
  assert.doesNotMatch(js+source("desk/validation.mjs"),/WebSocket|fetch\(|XMLHttpRequest|localStorage|sessionStorage|indexedDB|sendBeacon|innerHTML|kabusapi/i);
});
