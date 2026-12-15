import {all,defaults,header,fixture,parseHistory,exampleCSV,limits,review,calibration} from "./validation.mjs";
import {rules} from "./screen.mjs";

const $=id=>document.getElementById(id);
const text=(id,s)=>$(id).textContent=s;
const fmt=new Intl.NumberFormat("ja-JP",{maximumFractionDigits:1});
const num=x=>Number.isFinite(x)?fmt.format(x):"—";
const signed=x=>!Number.isFinite(x)?"—":x===0?"0":(x>0?"+":"−")+
  (Math.abs(x)<.05?Math.abs(x).toPrecision(2):num(Math.abs(x)));
const yen=x=>x==null?"—":signed(x)+"円";
const percent=x=>x==null?"—":(100*x).toFixed(1)+"%";
const tone=x=>x>0?"pos":x<0?"neg":"";
const date=x=>x.slice(5).replace("-","/");
const periods=["候補選び","検証","最終評価"];
const labels=["利確先行","損切り先行","時間切れ"];
const colors=["take","stop","expiry"];
const pageSize=10;
const btns=selector=>[...document.querySelectorAll(selector)];
function tag(name,cls="",value=null) {
  const e=document.createElement(name);
  if (cls) e.className=cls;
  if (value!==null) e.textContent=value;
  return e;
}
function svg(name,attrs) {
  const el=document.createElementNS("http://www.w3.org/2000/svg",name);
  for (const [k,v] of Object.entries(attrs)) el.setAttribute(k,v);
  return el;
}
function table(headers,rows,label) {
  const wrap=tag("div","scroll"),t=tag("table");
  wrap.tabIndex=0;
  t.setAttribute("aria-label",label);
  const tr=t.createTHead().insertRow();
  for(const title of headers) tr.append(tag("th","",title));
  const body=t.createTBody();
  for (const row of rows) {
    const tr=body.insertRow();
    for (const value of row) tr.insertCell().append(value);
  }
  wrap.append(t);
  return wrap;
}
let paths,report,cfg=defaults,phase=2,selected=0,tab="selection-log",page=0,source="架空データ",rerun=false;
const current=()=>report.periods[phase].results[selected];
const shortPeriod=p=>date(p.from)+" – "+date(p.to);
const pickLabel=()=>all[report.pick]?.label??"判定不能";
const chosen=r=>r.policy.rule==="none"?"見送り":r.policy.label;

function explain() {
  const i=report.candidate;
  const name=all[i]?.label;
  const r=report.periods[1].results[i];
  switch (report.reason) {
    case "selected": return "検証期間の平均は"+yen(r.mean)+"。標準誤差の2倍を引いても、1区間あたり"+yen(r.score)+"残りました。";
    case "cautious": return name+"の検証期間の平均は"+yen(r.mean)+"。標準誤差の2倍を引くと、1区間あたり"+yen(r.score)+"です。";
    case "nonpositive": return "候補選びの期間に、必要な約定数を満たして平均純損益がプラスになった戦略はありません。";
    case "constraints": return "条件に一致したすべての注文が、費用・資金・数量・損失上限のいずれかで見送りになりました。";
    case "uncertain": return name+"は検証期間の約定数・約定日数が不足しているか、未決済の区間があります。";
    default: return "候補選びに必要な約定20件・約定日10日以上と全区間の損益確定を満たす戦略がありません。";
  }
}
function summary() {
  text("source",source);
  text("description","2026年　"+report.dates.length+"日間・"+num(paths.length)+"区間　"+(source.startsWith("架空")?"実市場での収益性は未検証":"専用CSVの試算・実戦未検証"));
  text("pick",pickLabel());
  text("why-pick",explain());
  text("basis",rerun?"再試算です。同じ最終評価期間を見て条件を変えた場合、結果は参考値です。":
    "候補選びと検証に別々の期間を使います。最終評価の成績は選定に使いません。");
  text("conditions",cfg.size+"株　往復 "+num(cfg.fee)+"円 / 100株　資金 "+num(cfg.capital)+"円　損失上限 "+num(cfg.risk)+"円 / 回・"+num(cfg.daily)+"円 / 日");
  for(const [i,b] of btns("[data-phase]").entries()){
    const period=report.periods[i];
    b.querySelector("span").textContent=period.results[0].g+"日";
    b.title=shortPeriod(period);
  }
}
function comparisonBar(value,scale) {
  const g=svg("svg",{class:"bar",viewBox:"0 0 100 24",preserveAspectRatio:"none","aria-hidden":"true"});
  g.append(svg("line",{x1:50,y1:1,x2:50,y2:23}));
  if (value) {
    const length=Math.abs(value)/scale*48;
    g.append(svg("rect",{x:value<0?50-length:50,y:7,width:length,height:10,rx:2,class:value>0?"gain":"loss"}));
  }
  return g;
}
function icon(rule) {
  const s=svg("svg",{class:"strategy-icon",viewBox:"0 0 20 20","aria-hidden":"true"});
  const d={trend:"M2 15l6-6 3 3 7-8M12 4h6v6",rebound:"M2 5l6 10L18 5M12 5h6v6",none:"M4 10h12"};
  s.append(svg("path",{d:d[rule]}));
  return s;
}
function matrix() {
  const p=report.periods[phase],rows=p.results;
  for(const b of btns("[data-phase]")) b.setAttribute("aria-pressed",String(phase===Number(b.dataset.phase)));
  text("range-label",shortPeriod(p)+"　"+rows[0].g+"日間・"+num(rows[0].n)+"区間");
  text("comparison-note","平均は未約定・条件外を含む全区間で計算。"+(rows.some(r=>!r.valid)?"未決済などで損益が不明の戦略は集計を保留しています。":"行を選ぶと決済の内訳が変わります。"));
  const scale=Math.max(...rows.map(r=>Math.abs(r.mean)),1);
  const buttons=rows.map((r,i)=>{
    const {rule,minutes}=r.policy;
    const button=tag("button","gridrow "+rule);
    button.dataset.choice=i;
    const name=tag("span");
    name.append(icon(rule),rules[rule]?.label??"見送り");
    const avg=tag("span",tone(r.mean));
    avg.append(comparisonBar(r.mean,scale),tag("b","",signed(r.mean)));
    button.append(name,tag("span","",minutes?minutes+"分":"—"),avg,tag("span","error-col",num(r.se)),
      tag("span","",num(r.filled)),tag("span","sum-col "+tone(r.total),signed(r.total)));
    button.setAttribute("aria-label",chosen(r)+"、平均純損益 "+yen(r.mean)+"、標準誤差 "+num(r.se)+"円、約定 "+r.filled+"件、合計 "+yen(r.total));
    return button;
  });
  $("matrix").replaceChildren(...buttons);
}
function ring(r) {
  const show=r.valid && r.filled>0;
  $("distribution").hidden=!show;
  $("no-rates").hidden=show;
  $("keys").replaceChildren();
  $("donut").replaceChildren();
  if (!show) {
    text("no-rates",!r.valid?"損益が不明な区間があり、集計を保留しました。その後の区間は計算を停止しています。":
      r.policy.rule==="none"?"全区間で取引を行いません。比較の基準となる純損益は0円です。":
      r.counts.制約?"約定はありません。取引明細の「制約」で資金枠や費用などの理由を確認できます。":
      "この期間は約定がないため、利確・損切り・時間切れの割合を計算できません。");
    return;
  }
  let offset=0;
  text("fill-count",num(r.filled));
  for (const [i,d] of r.distribution.entries()) {
    const width=d.rate*100;
    if (width>0) {
      const gap=width===100?0:Math.min(1.1,width*.12);
      $("donut").append(svg("circle",{cx:60,cy:60,r:53,pathLength:100,class:colors[i],
        "stroke-dasharray":(width-gap)+" "+(100-width+gap),"stroke-dashoffset":-offset-gap/2}));
      offset+=width;
    }
    const line=tag("div","legend-line "+colors[i]);
    line.append(tag("i"),labels[i],tag("strong","",percent(d.rate)),tag("small","",d.count+"件"));
    $("keys").append(line);
  }
}
function detail() {
  const r=current();
  for(const b of $("matrix").children) b.setAttribute("aria-pressed",String(Number(b.dataset.choice)===selected));
  text("detail-title",chosen(r));
  text("detail-label",periods[phase]+" · "+(report.pick===selected?"選定結果":report.candidate===selected?"検証対象":"比較対象"));
  const metric=(label,s,cls="")=>{
    const box=tag("div");
    box.append(tag("span","",label),tag("strong",cls,s));
    return box;
  };
  $("insight").replaceChildren(metric("平均純損益 / 区間",yen(r.mean),tone(r.mean)),
    metric("標準誤差 / 区間",r.se===null?"—":num(r.se)+"円"));
  ring(r);
  $("numbers").replaceChildren(
    metric("純損益合計",yen(r.total),tone(r.total)),
    metric("平均 / 約定",yen(r.perFill)),
    metric("約定率",percent(r.fillRate)),
    metric("最大下落額",r.dd===null?"—":num(r.dd)+"円"),
    metric("最大連敗",r.worst===null?"—":r.worst+"回"),
    metric("勝率",percent(r.winRate)));
  text("unfilled","未約定 "+r.counts.未約定+"件　制約 "+r.counts.制約+"件　不明 "+r.counts.不明+"件");
  text("caveat",(source.startsWith("架空")?"上昇傾向を含む架空相場です。":"5秒ごとの気配から約定を仮定した試算です。")+
    " 決済の割合は買いが約定した取引に限ります。最大下落額は決済後の累積純損益の最高値からの下落幅です。");
  page=0;
  $("filter").value=r.valid && r.attempted?"orders":"all";
  panel(tab);
}
function stages() {
  const wrap=tag("div","stages");
  const i=report.candidate;
  const stages=report.periods.map((p,k)=>{
    const item=tag("article");
    item.append(tag("span","caption","0"+(k+1)+"　"+periods[k]+"　"+shortPeriod(p)));
    const index=k===2?report.pick:i;
    const r=p.results[index];
    let title,description;
    if (k===0) {
      title=r?chosen(r):"候補なし";
      description=r?"全"+r.n+"区間の平均純損益は"+yen(r.mean)+"。標本条件を満たした戦略の中で最大でした。":"十分な件数の約定が確定した戦略がありません。";
    } else if (k===1) {
      title=pickLabel();
      description=["selected","cautious"].includes(report.reason)?
        "平均 "+yen(r.mean)+"、標準誤差 "+num(r.se)+"円。平均から標準誤差の2倍を引いた値は "+yen(r.score)+" です。":explain();
    } else {
      title=r?chosen(r)+"　"+yen(r.total):"判定不能";
      description=!r?"選定できなかったため、評価対象はありません。":!r.valid?"未確定の損益があり、評価を保留しました。":
        r.policy.rule==="none"?"見送りを維持した場合の合計です。ほかの戦略の成績は比較用です。":
        r.n+"区間の合計です。"+(r.enough?"1区間平均は"+yen(r.mean)+"です。":"標本数の条件に届かず、評価は参考値です。");
    }
    item.append(tag("h3","",title),tag("p","",description));
    return item;
  });
  wrap.append(...stages);
  $("selection-log").replaceChildren(wrap,tag("p","note",
    "候補選びと検証では、それぞれ約定20件以上、約定日10日以上、全区間の損益確定が必要です。選んだ1案の検証値が0円以下なら見送ります。別の候補に差し替えることはありません。"));
}
function probabilities() {
  const r=current(),train=report.periods[0].results[selected],target=$("probabilities");
  if (!r.filled || !r.valid) {
    target.replaceChildren(tag("p","empty","全区間の損益が確定し、買いが約定した戦略を選んでください。"));
    return;
  }
  const c=calibration(train,r);
  const rows=r.distribution.map((d,i)=>[labels[i],d.count+"件",percent(d.rate),
    d.se===null?"—":num(100*d.se)+" pt",phase===0||!train.enough?"—":percent(train.distribution[i].rate),
    c?signed(c.gap[i]*100)+" pt":"—"]);
  const note=phase===0?"この期間の比率を固定し、検証・最終評価の各期間と比べます。":
    c?"3分類のBrierスコアは "+c.brier.toFixed(3)+"（0〜2、小さいほど予測誤差が小さい）。候補選びの比率をすべての約定に同じように当てはめた場合の値です。":
      "候補選びまたは表示期間の標本が約定20件・約定日10日を満たさないため、予測誤差の評価を保留します。";
  target.replaceChildren(table(["先に達した基準","件数","期間内の割合","標準誤差","候補選びの割合","差"],rows,"約定後の3分類"),
    tag("p","note","約定 "+r.filled+"件・"+r.filledDays+"日。"+note+" 標準誤差は日ごとにまとめて計算しています。差は表示期間から候補選びの割合を引いた値です。pt はパーセントポイントです。"));
}
function history() {
  const r=current(), filter=$("filter").value;
  const rows=r.rows.filter(x=>filter==="all" || (filter==="orders" ? x.entry!=null || x.reason==="未約定" : x.reason===filter));
  const start=page*pageSize,end=Math.min(start+pageSize,rows.length);
  $("prev").disabled=page===0;
  $("next").disabled=end>=rows.length;
  text("page-info",rows.length?num(start+1)+"–"+num(end)+" / "+num(rows.length)+"件":"0件");
  const pairs=(top,bottom)=>{
    const cell=tag("span","",top);
    if (bottom) cell.append(tag("small","",bottom));
    return cell;
  };
  const body=rows.slice(start,end).map(row=>[
    pairs(date(row.date)+"　"+row.time,row.code),
    pairs(row.reason,row.triggerTime),
    pairs(num(row.limit),row.stop!=null?num(row.target)+" / "+num(row.stop):""),
    pairs(num(row.entry),row.entryTime),
    pairs(row.exits?.length?row.exits.map(x=>num(x.price)+"円 × "+x.qty+"株").join("、"):"—",
      row.exits?.map(x=>x.time).join("、")),
    pairs(row.detail,row.fees!=null?"往復費用 "+num(row.fees)+"円":""),
    tag("b",tone(row.net),yen(row.net))
  ]);
  $("rows").replaceChildren(body.length?table(["判定時刻 / 銘柄","判定 / 到達時刻","指値 / 利確・損切","買値 / 約定時刻","売値・数量 / 決済時刻","理由・費用","純損益"],body,"区間別の判定と損益"):
    tag("p","empty","該当する区間がありません。"));
  text("footnote","全"+r.n+"区間　約定 "+r.filled+"件　未約定 "+r.counts.未約定+"件　制約 "+r.counts.制約+"件　対象外 "+r.counts.対象外+"件　見送り "+r.counts.見送り+"件　不明 "+r.counts.不明+"件　停止 "+r.counts.停止+"件");
}
function panel(which,scroll=false) {
  tab=which;
  for(const button of btns("[data-panel]")) {
    const show=button.dataset.panel===tab;
    button.setAttribute("aria-pressed",String(show));
    $(button.dataset.panel).hidden=!show;
    if (show && scroll) button.focus({preventScroll:true});
  }
  text("inspected",tab==="selection-log"?"3期間の比較":periods[phase]+"　"+chosen(current()));
  if (tab==="selection-log") stages();
  if (tab==="probabilities") probabilities();
  if (tab==="history") history();
  if (scroll) $("audit").scrollIntoView({block:"start"});
}
function load(next,config,kind,repeated=false) {
  // Compute before replacing the last good result. Never combine sources.
  const result=review(next,config);
  paths=next; cfg=config; report=result; source=kind; rerun=repeated;
  selected=report.candidate??1;
  phase=2;
  tab="selection-log";
  $("rows").replaceChildren();
  $("probabilities").replaceChildren();
  for (const id of ["footnote","page-info","fill-count"]) text(id,"");
  summary();matrix();detail();
  $("results").hidden=false;
  $("alert").hidden=true;
}
$("phases").onclick=e=>{
  const button=e.target.closest("[data-phase]");
  if (!button) return;
  phase=Number(button.dataset.phase);
  matrix();detail();
};
$("matrix").onclick=e=>{
  const button=e.target.closest("[data-choice]");
  if (!button) return;
  selected=Number(button.dataset.choice);
  detail();
  if (matchMedia("(max-width:910px)").matches) $("detail").scrollIntoView({block:"nearest"});
};
$("tab-buttons").onclick=e=>{
  const button=e.target.closest("[data-panel]");
  if (button) panel(button.dataset.panel);
};
$("show-history").onclick=()=>panel("history",true);
$("pick-button").onclick=()=>panel("selection-log",true);
$("prev").onclick=()=>{page--;history()};
$("next").onclick=()=>{page++;history()};
$("filter").onchange=()=>{page=0;history()};
$("guide-button").onclick=()=>$("guide").showModal();
for (const b of btns(".close")) b.onclick=()=>b.closest("dialog").close();
function fill(config) {
  for(const [key,value] of Object.entries(config)) $("form").elements.namedItem(key).value=value;
}
$("prefs").onclick=()=>{fill(cfg);$("config").showModal()};
$("reset-config").onclick=()=>fill(defaults);
$("form").onsubmit=e=>{
  e.preventDefault();
  const next=Object.fromEntries([...new FormData(e.currentTarget)].map(([key,v])=>[key,Number(v)]));
  const changed=Object.keys(cfg).some(k=>cfg[k]!==next[k]);
  load(paths,next,source,rerun || changed);
  $("config").close();
};
text("columns",header);
$("upload").onclick=()=>{
  text("file-status","");
  $("restore").disabled=!source.includes("CSV");
  $("input").showModal();
};
$("example").onclick=()=>{
  const link=tag("a");
  const url=URL.createObjectURL(new Blob([exampleCSV()],{type:"text/csv;charset=utf-8"}));
  link.href=url;
  link.download="invest-demo-snapshots.csv";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),3000);
};
let request=0;
$("input").onclose=()=>{
  request++;
  $("file-form").reset();
  $("load").disabled=false;
  text("file-status","");
};
$("restore").onclick=()=>{
  load(fixture(),cfg,"架空データ",rerun || Object.keys(cfg).some(k=>cfg[k]!==defaults[k]));
  $("input").close();
};
$("file-form").onsubmit=async e=>{
  e.preventDefault();
  const file=$("file").files[0];
  if (!$("permit").checked || !file) return;
  const ticket=++request;
  $("load").disabled=true;
  text("file-status","形式を検査中…");
  try {
    if (!file.name.toLowerCase().endsWith(".csv") || file.size>limits.bytes) throw Error("24 MiB 以下のCSVを選択してください。");
    const input=await file.text();
    if (request!==ticket || !$("input").open || !$("permit").checked || $("file").files[0]!==file) return;
    const next=parseHistory(input);
    load(next,cfg,next[0][0].grid==="demo"?"架空データ・CSV":"履歴CSV",rerun || source.includes("CSV"));
    $("input").close();
  } catch(err) {
    if (ticket===request) text("file-status",err.message+"　表示中の結果は変更していません。");
  } finally {
    if (ticket===request) $("load").disabled=false;
  }
};
$("file").onchange=$("permit").onchange=()=>{
  request++;
  $("load").disabled=false;
  text("file-status","");
};
try {load(fixture(),defaults,"架空データ")}
catch {
  text("alert","初期データの検証に失敗しました。再読み込みしてください。");
  $("alert").hidden=false;
}
