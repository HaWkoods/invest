import {registry} from "./feature-registry.mjs";
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e};
const labels={"bar.ohlcv":"時間足","trade.count":"約定回数","trade.turnover":"売買代金","trade.vwap":"VWAP","trade.rate":"約定頻度","price.return.simple":"単純収益率","price.return.log":"対数収益率","price.momentum":"モメンタム","price.true_range":"TR","volatility.realized":"実現変動性","volatility.return_std":"収益率標準偏差","volatility.atr":"ATR","ma.sma":"SMA","ma.ema":"EMA","ma.deviation":"移動平均乖離率","band.bollinger":"ボリンジャーバンド","oscillator.rsi":"RSI","oscillator.macd":"MACD","volume.relative":"相対出来高","price.channel":"価格チャネル","book.spread":"スプレッド","book.midpoint":"仲値","book.relative_spread":"相対スプレッド","book.imbalance":"最良気配不均衡","book.depth_imbalance":"深度別板不均衡","book.weighted_midpoint":"数量加重仲値"};
const defaults=["bar.ohlcv","trade.vwap","ma.sma","ma.ema","oscillator.rsi","oscillator.macd","band.bollinger","volatility.atr","volume.relative"];
const windows=[["sma_window","SMA・バンド窓",20],["ema_window","EMA窓",20],["rsi_window","RSI窓",14],["atr_window","ATR窓",14],["macd_fast","MACD短期",12],["macd_slow","MACD長期",26],["macd_signal","MACDシグナル",9],["volume_window","相対出来高窓",20],["channel_window","価格チャネル窓",20],["momentum_window","モメンタム窓",5],["volatility_window","変動性窓",20],["bollinger_k","バンド係数","2"]];
function parseSegments(text){
 const rows=text.split(/\r?\n/).filter(x=>x.trim()).map(x=>x.split(",").map(v=>v.trim()));
 const iso=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/;
 if(!rows.length||rows.some(r=>r.length!==2||!r.every(v=>iso.test(v)&&Number.isFinite(Date.parse(v)))||Date.parse(r[0])>=Date.parse(r[1])))throw Error("取引区間を開始,終了の形式で入力してください");
 return rows.map(([start,end])=>({start,end,basis:"user-confirmed source session"}));
}
function display(v){
 if(v===null||v===undefined)return "—";
 if(typeof v==="string")return v;
 if(v.kind==="approximate")return "≈ "+v.number.toPrecision(7);
 if("decimal" in v)return v.decimal;
 return Object.entries(v).map(([k,x])=>k+": "+display(x.value)+(x.quality!=="defined"?" ("+x.reasons.join(", ")+")":"")).join(" / ");
}
function numeric(v){if(v==null)return null;const x=typeof v==="string"?Number(v):v.kind==="approximate"?v.number:Number(v.decimal);return Number.isFinite(x)?x:null}
function table(headers,rows){const wrap=el("div",undefined,"scroll"),t=el("table",undefined,"analysis-table"),h=el("thead"),tr=el("tr");headers.forEach(x=>tr.append(el("th",x)));h.append(tr);t.append(h);const body=el("tbody");rows.forEach(row=>{const r=el("tr");row.forEach(x=>r.append(el("td",String(x??"—"))));body.append(r)});t.append(body);wrap.append(t);return wrap}
function metric(root,title,value){const d=el("div");d.append(el("div",title,"muted"),el("strong",String(value)));root.append(d)}
const NS="http://www.w3.org/2000/svg";
function svgEl(tag,attrs={},text){const e=document.createElementNS(NS,tag);Object.entries(attrs).forEach(([k,v])=>e.setAttribute(k,String(v)));if(text!==undefined)e.textContent=text;return e}
function displayEnd(points){for(let i=points.length-1;i>=0;i--)if(points[i].elapsed!=="future")return i+1;return 0}
function visible(points){const end=displayEnd(points);return points.slice(Math.max(0,end-120),end)}
function drawChart(root,a,results){
 const all=a.bars,end=displayEnd(all),shown=all.slice(Math.max(0,end-120),end),offset=end-shown.length;
 if(!shown.length){root.append(el("p","表示できる時間足がありません。"));return}
 const frame=el("div",undefined,"analysis-chart-card"),width=900,height=380,plot=780,left=45,top=20,priceH=245,volTop=285,volH=65;
 const S=svgEl("svg",{viewBox:"0 0 "+width+" "+height,role:"img","aria-label":"価格と出来高。末尾120足まで。欠測は空白。"});
 const colors={sma:"#c58b38",ema:"#2d9b87",vwap:"#608dc8",band:"#a07bc6"};
 const find=id=>results.find(r=>r.result_id==="result:"+id&&r.value?.points);
 const lines=[];
 for(const [id,name,color] of [["ma.sma","SMA",colors.sma],["ma.ema","EMA",colors.ema],["trade.vwap","VWAP",colors.vwap]]){const r=find(id);if(r)lines.push({name,color,values:r.value.points.slice(offset,end).map(p=>numeric(p.value))})}
 const bands=find("band.bollinger");if(bands)for(const k of ["upper","lower"])lines.push({name:"Band "+k,color:colors.band,values:bands.value.points.slice(offset,end).map(p=>numeric(p.value?.[k]?.value))});
 const prices=shown.flatMap(b=>["open","high","low","close"].map(k=>numeric(b.fields[k].value))).concat(lines.flatMap(l=>l.values)).filter(x=>x!==null);
 if(!prices.length){root.append(el("p","価格が確定できません。"));return}
 let min=Math.min(...prices),max=Math.max(...prices);const pad=Math.max((max-min)*.08,.01);min-=pad;max+=pad;
 const step=plot/shown.length,x=i=>left+step*(i+.5),y=p=>top+(max-p)/(max-min)*priceH;
 const vmax=Math.max(1,...shown.map(b=>numeric(b.fields.volume.value)??0));
 for(let i=0;i<=5;i++){const v=min+(max-min)*i/5;S.append(svgEl("line",{x1:left,x2:left+plot,y1:y(v),y2:y(v),stroke:"currentColor",opacity:.14}),svgEl("text",{x:left+plot+7,y:y(v)+4,fill:"currentColor","font-size":11},v.toFixed(2)))}
 for(const [i,b] of shown.entries()){
  const O=numeric(b.fields.open.value),H=numeric(b.fields.high.value),L=numeric(b.fields.low.value),C=numeric(b.fields.close.value),V=numeric(b.fields.volume.value);
  const color=O===null||C===null?"#888":C>=O?"#c75b59":"#309480",bw=Math.max(1,Math.min(12,step*.65));
  if(i&&b.segment_index!==shown[i-1].segment_index)S.append(svgEl("line",{x1:x(i)-step/2,x2:x(i)-step/2,y1:top,y2:volTop+volH,stroke:"currentColor","stroke-dasharray":"3 4",opacity:.4}));
  if(H!==null&&L!==null)S.append(svgEl("line",{x1:x(i),x2:x(i),y1:y(H),y2:y(L),stroke:color,"stroke-dasharray":O===null||C===null?"3 2":"none",opacity:b.coverage==="full"?1:.65}));
  if(O!==null&&C!==null)S.append(svgEl("rect",{x:x(i)-bw/2,y:y(Math.max(O,C)),width:bw,height:Math.max(1,Math.abs(y(O)-y(C))),fill:color,opacity:b.coverage==="full"?1:.65}));
  if(V!==null)S.append(svgEl("rect",{x:x(i)-bw/2,y:volTop+volH-V/vmax*volH,width:bw,height:V/vmax*volH,fill:"#8096ad",opacity:b.coverage==="full"?.9:.45}));
 }
 for(const l of lines){
  let path="",active=false;for(const [i,v] of l.values.entries()){if(v===null){active=false;continue}if(i&&shown[i].segment_index!==shown[i-1].segment_index)active=false;path+=(active?" L":" M")+x(i)+" "+y(v);active=true}
  S.append(svgEl("path",{d:path,fill:"none",stroke:l.color,"stroke-width":1.6}));
 }
 for(const i of [...new Set([0,Math.floor(shown.length/2),shown.length-1])]){
  const label=new Date(shown[i].start).toLocaleString("ja-JP",{timeZone:"Asia/Tokyo",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit"});
  S.append(svgEl("text",{x:x(i),y:height-5,fill:"currentColor","font-size":11,"text-anchor":i===0?"start":i===shown.length-1?"end":"middle"},label))
 }
 frame.append(el("h3","価格・出来高"),S,el("p","JST / 末尾 "+shown.length+" / "+all.length+" 足。破線＝始値・終値未確定、薄色＝完全収録未確認。欠測は補間しません。"));
 const legend=el("p");for(const l of lines){const sp=el("span","　"+l.name);sp.style.color=l.color;legend.append(sp)}frame.append(legend);root.append(frame);
}
function drawIndicator(root,result,components,title){
 const all=result?.value?.points;if(!all?.length)return;
 const ps=visible(all),sets=components.map(([key,color,name])=>({color,name,values:ps.map(p=>numeric(key?p.value?.[key]?.value:p.value))}));
 const vs=sets.flatMap(x=>x.values).filter(x=>x!==null);
 if(!vs.length)return;
 const min0=Math.min(...vs),max0=Math.max(...vs),pad=Math.max((max0-min0)*.08,.00001),min=min0-pad,max=max0+pad;
 const svg=svgEl("svg",{viewBox:"0 0 900 150",role:"img","aria-label":title});
 const x=i=>45+780*(i+.5)/ps.length,y=v=>10+(max-v)/(max-min)*110;
 for(const v of [min0,(min0+max0)/2,max0])svg.append(svgEl("line",{x1:45,x2:825,y1:y(v),y2:y(v),stroke:"currentColor",opacity:.14}),svgEl("text",{x:830,y:y(v)+3,fill:"currentColor","font-size":10},v.toPrecision(5)));
 for(const series of sets){let d="",active=false;series.values.forEach((v,i)=>{if(v===null){active=false;return}if(i&&ps[i].segment_index!==ps[i-1].segment_index)active=false;d+=(active?" L":" M")+x(i)+" "+y(v);active=true});svg.append(svgEl("path",{d,fill:"none",stroke:series.color,"stroke-width":1.7}))}
 const card=el("div",undefined,"analysis-chart-card"),legend=el("p");for(const s of sets){const e=el("span","　"+s.name);e.style.color=s.color;legend.append(e)}
 card.append(el("h3",title),svg,legend,el("p","末尾 "+ps.length+" 点。欠測は補間しません。"));root.append(card)
}
function render(run){
 const metrics=$("analysis-metrics"),chart=$("analysis-chart"),root=$("analysis-results");metrics.replaceChildren();chart.replaceChildren();root.replaceChildren();
 const results=run.results,a=results.find(r=>r.feature_id==="bar.ohlcv")?.value?.aggregation;
 metric(metrics,"計算結果",results.length);metric(metrics,"データ区分",results[0]?.dataset_kind??"—");metric(metrics,"分析モード",run.settings.mode);
 if(a){metric(metrics,"元約定行",a.source_row_count);metric(metrics,"時間足",a.bars.length);metric(metrics,"完全収録足",a.bars.filter(b=>b.coverage==="full").length);metric(metrics,"境界・未割当行",a.boundary_events.reduce((n,b)=>n+b.observed_row_count,0)+a.unassigned_rows.length);drawChart(chart,a,results);
  const find=id=>results.find(r=>r.result_id==="result:"+id);
  drawIndicator(chart,find("oscillator.rsi"),[[null,"#a07bc6","RSI"]],"RSI");
  drawIndicator(chart,find("oscillator.macd"),[["macd","#608dc8","MACD"],["signal","#c58b38","Signal"],["histogram","#2d9b87","Histogram"]],"MACD");
  drawIndicator(chart,find("volatility.atr"),[[null,"#608dc8","ATR"]],"ATR");
  const d=el("details");d.append(el("summary","時間足明細（末尾120足）"),table(["開始","始値","高値","安値","終値","数量","範囲・理由"],visible(a.bars).map(b=>[b.start,...["open","high","low","close","volume"].map(k=>display(b.fields[k].value)),b.coverage+" / "+[...new Set([...b.reasons,...Object.values(b.fields).flatMap(f=>f.reasons)])].join(", ")])));root.append(d);
 }
 const rows=results.filter(r=>r.feature_id!=="bar.ohlcv").map(r=>{const points=r.value?.points,p=points?points[displayEnd(points)-1]:null,v=points?(p?.value??null):r.value;return [labels[r.feature_id]??r.feature_id,r.result_id,display(v),p?.unit??r.unit??"—",p?.value_scope??r.value_scope,[...new Set([...r.reasons,...(p?.reasons??[])])].join(", ")||"—"]});
 root.append(el("h3","特徴量（系列は分析基準時刻までの末尾の足）"),table(["特徴量","結果ID","値","単位","範囲","理由"],rows));
 for(const r of results.filter(r=>r.value?.points?.length)){const d=el("details");d.append(el("summary",(labels[r.feature_id]??r.feature_id)+" · "+r.result_id+"（末尾120点）"),table(["開始","値","範囲","理由"],visible(r.value.points).map(p=>[p.start,display(p.value),p.value_scope,p.reasons.join(", ")||"—"])));root.append(d)}
 $("analysis-output").hidden=false;
}
// The suggested cutoff is the end of the latest displayed second, not acquisition time.
function csvAnalysisDefaults(packet,o){
 if(packet.dataset_kind!=="observed"||o.kind!=="trades"||!o.source_ids.length||!o.source_ids.every(id=>packet.sources.some(s=>s.id===id&&s.kind==="csv")))return null;
 const times=(o.data.trades??[]).map(r=>r.trade_time).filter(t=>typeof t==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/.test(t)).map(Date.parse).filter(Number.isFinite);
 if(!times.length)return null;
 const latest=times.reduce((a,b)=>Math.max(a,b),-Infinity),day=new Date(latest+9*3600000).toISOString().slice(0,10);
 return {asOf:new Date(latest+1000).toISOString().replace(".000Z","Z"),day,scope:"observed_rows"};
}
function quickDays(packet,o){
 if(!csvAnalysisDefaults(packet,o)||!packet.instruments.some(i=>i.id===o.instrument_id&&i.venue==="XTKS"))return [];
 const rows=o.data.trades??[],days=new Map();
 for(const r of rows){
  if(typeof r.trade_time!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/.test(r.trade_time))return [];
  const t=Date.parse(r.trade_time);if(!Number.isFinite(t))return [];
  const d=new Date(t+9*3600000).toISOString().slice(0,10);
  days.set(d,Math.max(days.get(d)??-Infinity,t));
 }
 if((o.field_notes??[]).some(n=>!["transcribed","user_corrected"].includes(n.status)&&(/\/trade_time$/.test(n.path)||/^\/trades(?:\/\d+)?$/.test(n.path))))return [];
 return [...days].sort((a,b)=>b[0].localeCompare(a[0])).map(([day,t])=>({day,asOf:new Date(t+1000).toISOString().replace(".000Z","Z"),clock:new Date(t+9*3600000).toISOString().slice(11,19)}));
}
function quickSettings(packet,o,day,width){
 const chosen=quickDays(packet,o).find(x=>x.day===day);
 if(!chosen)throw Error("対象日またはCSV時刻を確認してください。詳細分析も利用できます。");
 if(![10,30,60,180,300,900].includes(width))throw Error("時間足を選択してください");
 // Standard session template is an exploratory assumption, not a verified calendar.
 const segment=(a,b)=>({start:day+"T"+a+"+09:00",end:day+"T"+b+"+09:00",basis:"exploratory standard TSE session template; calendar unverified"});
 return {observation_id:o.id,mode:"exploratory",analysis_as_of:chosen.asOf,interval_seconds:width,segments:[segment("09:00:00","11:30:00"),segment("12:30:00","15:30:00")],coverage_ranges:[],series_scope:"observed_rows",compact_provenance:true,time_precision:"second",time_basis:"exploratory assumption: CSV displayed whole seconds represent [second, second+1s); intra-second ordering unknown",workflow:"quick",selected_jst_day:day};
}
function initAnalysis({getSchema,loadPacket,hasInput,save}){
 let packet=null,worker=null,last=null,serial=0,dayOptions=[];
 const status=s=>$("analysis-status").textContent=s;
 function stop(){serial++;if(worker){worker.terminate();worker=null}$("analysis-run").disabled=!packet;$("analysis-cancel").disabled=true}
 function clearResult(){stop();last=null;$("analysis-download").disabled=true;$("analysis-output").hidden=true;status("")}
 function reset(){packet=null;clearResult();$("analysis").hidden=true}
 function settingsFields(){const box=$("analysis-windows");for(const [key,label,v] of windows){const l=el("label",label),input=el("input");input.id="analysis-"+key;input.type=typeof v==="number"?"number":"text";input.value=String(v);if(typeof v==="number"){input.min="1";input.max="500";input.step="1"}l.append(input);box.append(l)}}
 settingsFields();
 function syncWorkflow(){
  const quick=$("analysis-workflow").value==="quick"&&dayOptions.length>0;
  $("analysis-manual").hidden=quick;$("analysis-day-label").hidden=!quick;$("analysis-quick-note").hidden=!quick;
  if(quick){
   const d=dayOptions.find(x=>x.day===$("analysis-day").value)??dayOptions[0];
   $("analysis-quick-note").textContent=d.day+"　最終収録約定 "+d.clock+"（日本時間）｜前場 9:00–11:30・後場 12:30–15:30 を仮定。収録行のみの探索分析です。取引カレンダー・完全性・秒内順序は未確認です。";
  }else $("analysis-advanced").open=true;
 }
 function selectObs(){clearResult();const o=packet?.observations.find(x=>x.id===$("analysis-observation").value);if(!o){$("analysis-run").disabled=true;return}
  const suggested=csvAnalysisDefaults(packet,o);
  $("analysis-default-note").textContent=suggested?"CSVの最新約定秒から探索用の基準時刻を提案しています。収録行のみの分析です。取引区間・秒時刻の扱いを確認してください。":"日付と区間は原資料に照合してください。提案は取引カレンダーの検証結果ではありません。";
  $("analysis-asof").value=packet.analysis_as_of??suggested?.asOf??"";
  $("analysis-mode").value="exploratory";$("analysis-scope").value=suggested?.scope??"covered_market_interval";
  const book=o.kind==="order_book";$("analysis-trades").hidden=book;$("analysis-trades-advanced").hidden=book;$("analysis-windows").hidden=book;$("analysis-book").hidden=!book;$("analysis-kind").textContent=(packet.dataset_kind==="synthetic"?"架空データ":"観測データ")+" / "+(book?"注文板":"約定");
  dayOptions=quickDays(packet,o);$("analysis-day").replaceChildren();for(const d of dayOptions){const opt=el("option",d.day);opt.value=d.day;$("analysis-day").append(opt)}
  $("analysis-day").value=dayOptions[0]?.day??"";
  $("analysis-workflow").value=dayOptions.length?"quick":"manual";$("analysis-workflow").disabled=!dayOptions.length;
  $("analysis-advanced").open=!dayOptions.length;syncWorkflow();
  const root=$("analysis-features");root.replaceChildren();for(const f of registry.filter(f=>f.status==="implemented"&&f.id.startsWith("book.")===book)){const l=el("label"),c=el("input");c.type="checkbox";c.value=f.id;c.checked=book||defaults.includes(f.id);l.append(c,document.createTextNode(" "+(labels[f.id]??f.id)));root.append(l)}
  $("analysis-confirm").checked=false;$("analysis-full").checked=false;$("analysis-full").disabled=o.data.coverage!=="full";
  if(!book){
   const times=(o.data.trades??[]).map(r=>Date.parse(r.trade_time??"")).filter(Number.isFinite);
   const latest=times.reduce((a,b)=>Math.max(a,b),-Infinity);
   const day=Number.isFinite(latest)?new Date(latest+9*3600000).toISOString().slice(0,10):"";
   $("analysis-segments").value=day?day+"T09:00:00+09:00,"+day+"T11:30:00+09:00\n"+day+"T12:30:00+09:00,"+day+"T15:30:00+09:00":"";
  }
  $("analysis-run").disabled=false;
 }
 function setPacket(p){reset();packet=p;const obs=p.observations.filter(x=>["trades","order_book"].includes(x.kind)).sort((a,b)=>Number(b.kind==="trades")-Number(a.kind==="trades"));$("analysis").hidden=false;$("analysis-observation").replaceChildren();for(const o of obs){const ins=p.instruments.find(i=>i.id===o.instrument_id);const opt=el("option",(ins?.code??o.instrument_id)+" ・ "+(o.kind==="trades"?"ティック":"注文板")+" ("+o.id+")");opt.value=o.id;$("analysis-observation").append(opt)}$("analysis-asof").value=p.analysis_as_of??"";$("analysis-mode").value="exploratory";$("analysis-scope").value="covered_market_interval";selectObs();if(!obs.length)status("約定・注文板の観測がありません。日足の独立分析は未対応です。")}
 $("analysis-observation").onchange=selectObs;
 $("analysis-workflow").onchange=()=>{clearResult();syncWorkflow()};$("analysis-day").onchange=()=>{clearResult();syncWorkflow()};
 $("analysis").addEventListener("input",e=>{if(!["analysis-observation","analysis-workflow","analysis-day"].includes(e.target.id))clearResult()});
 $("analysis-cancel").onclick=()=>{clearResult();status("分析を中止しました。")};
 async function loadSample(){if(hasInput()&&!confirm("架空データで現在の入力を置き換えますか？"))return;try{const r=await fetch("analysis-sample.json");if(!r.ok)throw Error(r.status);loadPacket(await r.text());if(!packet)throw Error("架空データの入力検査に失敗");$("analysis-segments").value="2026-12-09T09:00:00+09:00,2026-12-09T10:00:00+09:00";$("analysis-confirm").checked=true;$("analysis-full").checked=true;status("架空の60分間の完全収録データ。分析実行を押してください。")}catch(e){status("サンプル読込失敗: "+e.message)}}
 $("analysis-sample").onclick=loadSample;$("analysis-sample-top").onclick=loadSample;
 $("analysis-run").onclick=()=>{
  clearResult();try{
   if(!packet)throw Error("入力を検査してください");
   const o=packet.observations.find(x=>x.id===$("analysis-observation").value);
   if(!o)throw Error("観測を選択してください");
   const requests=Array.from($("analysis-features").querySelectorAll("input:checked"),x=>x.value);
   if(!requests.length)throw Error("特徴量を選択してください");
   const quick=$("analysis-workflow").value==="quick"&&dayOptions.length>0;
   const mode=quick?"exploratory":$("analysis-mode").value,asOf=$("analysis-asof").value.trim()||null;
   const s=quick?quickSettings(packet,o,$("analysis-day").value,Number($("analysis-width").value)):{observation_id:o.id,mode,analysis_as_of:asOf};
   if(o.kind==="trades"){
    if(!quick){
    if(!$("analysis-confirm").checked){$("analysis-advanced").open=true;throw Error("詳細設定で時刻精度と取引区間を確認してください");}
    if(!asOf)throw Error("分析基準時刻を指定してください");
    s.interval_seconds=Number($("analysis-width").value);s.segments=parseSegments($("analysis-segments").value);s.coverage_ranges=$("analysis-full").checked?s.segments.map(x=>({...x,basis:"user-confirmed complete source coverage"})):[];s.series_scope=$("analysis-scope").value;s.compact_provenance=true;s.time_precision="second";s.time_basis="user-confirmed second-truncated source";
    if(mode==="point_in_time"&&s.series_scope==="observed_rows")throw Error("観測行モードは探索専用です");
    }
    for(const [k,,v] of windows)s[k]=typeof v==="number"?Number($("analysis-"+k).value):$("analysis-"+k).value.trim();
   }else{s.book_depth=Number($("analysis-depth").value);s.max_book_age_seconds=Number($("analysis-age").value)}
   const token=++serial;worker=new Worker(new URL("./analysis-worker.mjs",import.meta.url),{type:"module"});$("analysis-run").disabled=true;$("analysis-cancel").disabled=false;status("計算中…（ブラウザ内）");
   worker.onmessage=e=>{if(token!==serial)return;const run=e.data;stop();if(!run.ok){status("分析エラー: "+run.errors.map(x=>x.message??String(x)).join(" / "));return}try{render(run);last=run;$("analysis-download").disabled=false;status("分析完了。"+(quick?"収録データに基づく探索分析です。":mode==="exploratory"?"探索分析です。":"時点整合性検査モードです。"))}catch(err){status("表示エラー: "+err.message)}};
   worker.onerror=e=>{if(token!==serial)return;stop();status("計算処理エラー: "+e.message)};
   worker.postMessage({packet,observationSchema:getSchema(),settings:s,requests});
  }catch(e){stop();status("分析設定エラー: "+e.message)}
 };
 $("analysis-download").onclick=()=>{if(last)save(JSON.stringify({derived_bundle_version:"0.1",input_packet_ref:last.input_packet_ref,settings:last.settings,requests:last.requests,results:last.results},null,2)+"\n","invest-derived.json")};
 return {reset,setPacket,loadSample};
}
export {initAnalysis,parseSegments,display,numeric,displayEnd,csvAnalysisDefaults,quickDays,quickSettings};
