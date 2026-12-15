import {STEP,LAST,defaults,symbols,rules,settings,bookStats,generate,experiment,account,decide,enter,pnl,settle} from "./model.mjs";

const $=id=>document.getElementById(id);
const text=(id,value)=>$(id).textContent=value;
const money=new Intl.NumberFormat("ja-JP",{maximumFractionDigits:1});
const fmt=x=>Number.isFinite(x)?money.format(x):"—";
const signed=x=>x===null?"—":(x>0?"+":"")+fmt(x);
const tone=x=>x>0?"pos":x<0?"neg":"";
const percent=(n,d)=>d?(n/d*100).toFixed(1)+"%":"—";
const time=i=>new Date((9*3600+30*60+i*STEP)*1000).toISOString().slice(11,19);
const labels={ready:"模擬候補",wait:"条件待ち",skip:"見送り",missing:"判定不能",held:"保有中"};
const badge=state=>'<span class="badge '+state+'">'+labels[state]+'</span>';
const metric=(label,value,cls="")=>'<div><span class="caption">'+label+'</span><strong class="'+cls+'">'+value+'</strong></div>';
const quoteMetric=(label,p,cls="")=>metric(label,fmt(p)+(Number.isFinite(p)?" <small>円</small>":""),cls);
const table=(cols,body)=>'<div class="scroll"><table><thead><tr>'+cols.map(x=>'<th>'+x+'</th>').join("")+'</tr></thead><tbody>'+body.map(row=>'<tr>'+row.map(x=>'<td>'+x+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>';
const empty=msg=>'<p class="empty">'+msg+'</p>';
const scenarios=new Map(symbols.map(s=>[s.code,generate(s)]));
const quote=code=>scenarios.get(code)[frame];
const describe=code=>symbols.find(s=>s.code===code);
let frame=0,selected=symbols[0].code,cfg=defaults,stats=experiment(cfg),a=account(),timer=null,hideToast;
let tab="holdings";
function toast(message){
  clearTimeout(hideToast);text("toast",message);$("toast").hidden=false;
  hideToast=setTimeout(()=>$("toast").hidden=true,2800);
}
function menu(which,scroll=false) {
  tab=which;
  for(const btn of document.querySelectorAll("[data-tab]")){
    const show=btn.dataset.tab===which;
    btn.setAttribute("aria-pressed",String(show));
    $(btn.dataset.tab).hidden=!show;
  }
  if(scroll)$("report").scrollIntoView({block:"nearest"});
}
function list(){
  const rows=symbols.map(s=>({s,q:quote(s.code),d:decide(quote(s.code),cfg,stats,a)}));
  const view=rows.filter(r=>$("filter").value==="all"||r.d.state===$("filter").value);
  text("count",view.length+" / "+rows.length);
  const visible=new Set(view.map(r=>r.s.code));
  for(const el of [...$("list").children])if(!visible.has(el.dataset.code))el.remove();
  if(!view.length)$("list").innerHTML=empty("該当する銘柄はありません。");
  for(const {s,q,d} of view){
    let b=$("s-"+s.code);
    if(!b){
      b=document.createElement("button");b.className="watchrow";b.dataset.code=s.code;b.id="s-"+s.code;
      $("list").append(b);
    }
    b.setAttribute("aria-pressed",String(s.code===selected));
    const diff=q.price-s.previous;
    b.innerHTML='<span>'+s.name+'<small>'+s.code+'</small></span><span><strong>'+fmt(q.price)+'</strong><small class="'+tone(diff)+'">'+(diff>0?"+":"")+(diff/s.previous*100).toFixed(2)+'%</small></span>'+badge(d.state);
  }
  text("summary","候補 "+rows.filter(r=>r.d.state==="ready").length+"　保有 "+a.positions.size+"　単位 円");
}
function detail(){
  const s=describe(selected),q=quote(selected),d=decide(q,cfg,stats,a),p=a.positions.get(selected);
  const book=bookStats(q.bid,q.ask,q.bidQty,q.askQty),diff=q.price-s.previous;
  text("code",s.code);text("name",s.name);text("phase","模擬市場  /  "+time(frame));text("last",fmt(q.price));
  text("change",signed(diff)+" 円  ("+(diff>0?"+":"")+(diff/s.previous*100).toFixed(2)+"%)");
  $("change").className=tone(diff);
  $("metrics").innerHTML=quoteMetric("最良買気配",q.bid)+quoteMetric("最良売気配",q.ask)+quoteMetric("VWAP",q.vwap)+
    metric("板の偏り  QI",book?signed(book.qi*100)+"%":"—",tone(book?.qi));
  $("badge").className="badge "+d.state;text("badge",labels[d.state]);
  const rule=p?.rule??d.rule,plan=p??d.plan;
  text("rule",rule?rules[rule].label:"新規取引を保留");
  text("term",p?"決済期限 "+time(p.deadline):"最長 "+cfg.minutes+"分");
  text("why",p?p.pending?"決済待ちの残数があります。":"最良買気配で評価。利確・損切り・期限に達すると自動で模擬決済します。":d.reason);
  const checks=d.checks??[];
  $("evidence").hidden=!!p||!checks.length;
  if(!p&&checks.length){
    const passed=k=>checks.filter(c=>c[k]).length;
    text("check-summary","追随 "+passed("trend")+"/4　反発 "+passed("rebound")+"/4");
    const status=(row,key,i)=>'<span class="'+(row[key]?"pos":"dim")+'">'+(row[key]?"✓ ":"× ")+row.requirements[i]+'</span>';
    $("checks").innerHTML=table(["条件","観測値","上昇追随","押し目反発"],checks.map(c=>
      [c.label,fmt(c.value)+c.unit,status(c,"trend",0),status(c,"rebound",1)]));
  }else $("checks").replaceChildren();
  $("prices").hidden=!plan;
  $("prices").innerHTML=plan?quoteMetric(p?"取得単価":"買値候補",plan.entry)+quoteMetric("利確基準",plan.target,"pos")+quoteMetric("損切り基準",plan.stop,"neg"):"";
  $("cash").hidden=!plan;
  if(plan){
    const n=p?.left??cfg.size, net=price=>p?pnl(p,price):price===plan.target?plan.profit:-plan.loss;
    text("cash",n+"株の純損益　利確時 "+signed(net(plan.target))+"円　損切り時 "+signed(net(plan.stop))+"円　往復費用 "+fmt((p?.fee??cfg.fee)*n/100)+"円込み");
  }
  const e=stats[rule];$("outcome").hidden=!e||!!p;
  if(e&&!p){
    text("unit","/ "+cfg.size+"株");text("average",signed(e.mean)+" 円");$("average").className=tone(e.mean);
    text("label","架空の検証 "+e.n+"件・決済の内訳");
    $("up").style.flex=e.take;$("down").style.flex=e.stop;$("neutral").style.flex=e.timeout;
    $("legend").innerHTML='<span class="pos">利確 '+percent(e.take,e.filled)+'</span><span class="neg">損切 '+percent(e.stop,e.filled)+'</span><span>期限 '+percent(e.timeout,e.filled)+'</span>';
  }
  text("warning",p?"残り "+p.left+"株　今すべて決済した場合の試算 "+(book&&q.bidQty>=p.left?signed(pnl(p,q.bid))+"円（費用込み）":"数量不足で算出不可"):
    !plan?"買い数量 "+fmt(q.bidQty)+"株　売り数量 "+fmt(q.askQty)+"株　直近30秒 "+signed(q.delta)+"円":
    d.state==="ready"?"気配差拡大・板の偏り低下・価格条件の変化で候補を取り下げます。":"");
  text("risk",p?"模擬取得 "+time(p.opened):plan?"想定損失 "+fmt(plan.loss)+"円  /  上限 "+fmt(cfg.risk)+"円":"往復費用 "+cfg.fee+"円 / 100株");
  const b=$("buy");
  b.disabled=!p&&d.state!=="ready";
  text("buy",p?"保有を確認":cfg.size+"株を模擬購入");
}
function report(){
  text("held-count",a.positions.size);
  $("total").innerHTML='実現損益 <b class="'+tone(a.realized)+'">'+signed(a.realized)+' 円</b>';
  const positions=[...a.positions.values()].map(p=>{
    const q=quote(p.code),ok=q.bidQty>=p.left&&Number.isFinite(q.bid),net=ok?pnl(p,q.bid):null;
    const action=(qty,label)=>'<button data-sell="'+p.code+'" data-qty="'+qty+'" '+(a.used.get(p.code)===frame||!q.bid||q.bidQty<100||p.pending?"disabled":"")+'>'+label+'</button>';
    return [describe(p.code).name,p.left+"株",fmt(p.entry),time(p.deadline),'<b class="'+tone(net)+'">'+signed(net)+'</b>',
      p.pending?"残数決済待ち":(p.left>100?action(100,"100株決済"):"")+action(p.left,"全決済")];
  });
  $("holdings").innerHTML=positions.length?table(["銘柄","残数","取得単価","期限","費用込み評価損益","模擬操作"],positions)+'<p class="note">購入・決済後は「+5秒」か「再生」で次の気配へ。決済は表示された買い数量までです。</p>':empty("模擬保有はありません。候補を選び、模擬購入して再生すると決済まで確認できます。");
  const ledger=a.sales.map(r=>[time(r.i),describe(r.code).name,r.reason,r.qty+"株",fmt(r.entry),fmt(r.exit),'<b class="'+tone(r.net)+'">'+signed(r.net)+'</b>']);
  $("ledger").innerHTML=ledger.length?table(["時刻","銘柄","決済理由","数量","取得単価","決済単価","純損益（円）"],ledger):empty("決済済みの模擬取引はありません。");
}
function showStats(){
  const rows=Object.entries(stats).map(([k,r])=>[rules[k].label,r.n,r.take,r.stop,r.timeout,r.missed,r.unknown,signed(r.mean),fmt(r.se)]);
  rows.push(["見送り","—","—","—","—","—","—","0","—"]);
  $("stats").innerHTML=table(["戦略","機会","利確","損切り","期限","未約定","不明","平均純損益（円）","標準誤差（円）"],rows)+
  '<div class="note">'+cfg.size+'株・最長'+cfg.minutes+'分・往復費用 '+cfg.fee+'円 / 100株。利確・損切りは先に触れた基準で分類します。<br>各戦略の条件に合わせた上昇傾向のある架空経路を120本ずつ生成し、最良売気配で買い、最良買気配で決済しました。戦略ごとに開始条件が異なります。表示値はこの人工的な相場だけの集計で、実市場の予測や戦略間の優劣を示しません。損失枠による採否は集計後に判定します。<br><a class="link" href="review.html">共通の区間で6通りの戦略と見送りを比較する →</a></div>';
}
function render(){
  text("clock",time(frame));text("play",frame===LAST?"終了":timer?"Ⅱ 停止":"▶ 再生");
  $("play").setAttribute("aria-pressed",String(Boolean(timer)));
  $("step").disabled=$("play").disabled=frame===LAST;
  list();detail();report();
}
function pause(){clearInterval(timer);timer=null}
function next(){
  if(frame>=LAST)return;
  frame++;
  for(const key of [...a.positions.keys()]){
    const sale=settle(a,quote(key));
    if(sale)toast(describe(key).name+"　"+sale.reason+"　"+signed(sale.net)+"円");
  }
  if(frame===LAST){pause();toast("再生が終了しました。↺ で最初に戻れます。")}
  render();
}
$("list").onclick=event=>{
  const b=event.target.closest("[data-code]");if(!b)return;
  selected=b.dataset.code;render();
  if(matchMedia("(max-width:850px)").matches)$("focus").scrollIntoView({block:"start"});
};
$("filter").onchange=()=>{
  list();
  const first=$("list").querySelector("button");
  if(first&&!$("s-"+selected))selected=first.dataset.code;
  render();
};
$("play").onclick=()=>{if(timer)pause();else timer=setInterval(next,1000);render()};
$("step").onclick=()=>{pause();next()};
$("reset").onclick=()=>{
  pause();render();
  if((a.positions.size||a.sales.length)&&!confirm("模擬保有と決済履歴を消して、最初に戻しますか？"))return;
  frame=0;a=account();selected=symbols[0].code;$("filter").value="all";$("toast").hidden=true;menu("holdings");render();
};
$("buy").onclick=()=>{
  if(a.positions.has(selected)){menu("holdings",true);return}
  if(enter(a,quote(selected),cfg,stats)){
    toast(describe(selected).name+"　"+cfg.size+"株を模擬購入しました。");
    $("filter").value="all";render();menu("holdings",true);
  }
};
$("holdings").onclick=event=>{
  const b=event.target.closest("[data-sell]");if(!b)return;
  const sale=settle(a,quote(b.dataset.sell),Number(b.dataset.qty));
  if(sale){render();toast(sale.qty+"株を模擬決済　"+signed(sale.net)+"円")}
};
$("tab-buttons").onclick=e=>{const t=e.target.closest("[data-tab]");if(t)menu(t.dataset.tab)};
$("show-stats").onclick=()=>menu("stats",true);
function fill(c){for(const [k,v] of Object.entries(c))$("form").elements.namedItem(k).value=v}
$("prefs").onclick=()=>{pause();render();fill(cfg);$("config").showModal()};
$("initial").onclick=()=>fill(defaults);
$("form").onsubmit=e=>{
  e.preventDefault();
  cfg=settings(Object.fromEntries([...new FormData(e.currentTarget)].map(([k,v])=>[k,Number(v)])));
  stats=experiment(cfg);$("config").close();showStats();render();toast("取引条件を更新しました。");
};
$("local").onclick=()=>{pause();render();$("guide").showModal()};
for(const b of document.querySelectorAll(".close"))b.onclick=()=>b.closest("dialog").close();
document.addEventListener("visibilitychange",()=>{if(document.hidden){pause();render()}});
showStats();render();
