import {parseCSV,detectCSV,decodeCSV,filenameCode,importCSV,combineCSV,mergePackets} from "./csv-import.mjs";
import {summarizeQuote,summarizeVWAP} from "./quote-summary.mjs?v=0266";
const $=id=>document.getElementById(id),el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e};
// Display-only formatting. Preserve exact underlying derived values and ambiguity.
function quoteDisplay(key,field,result){
 const reasons={ORDER_AMBIGUOUS:"同一時刻内の約定順序が不明",NO_OBSERVED_ROWS:"対象範囲に収録約定なし",MISSING_PRICE:"価格の欠測",MISSING_QUANTITY:"数量の欠測",UNCONFIRMED_TRADE:"約定の成立を確認できない行あり"};
 const group=s=>String(s).replace(/\B(?=(\d{3})+(?!\d))/g,",");
 const price=s=>String(s)+" 円";
 if(field.value===null){
  const candidates=key==="first_price"?result.first_candidates:key==="last_price"?result.last_candidates:[];
  return {value:field.reason==="ORDER_AMBIGUOUS"&&candidates.length>1?candidates.map(price).join(" / "):"—",note:field.reason==="ORDER_AMBIGUOUS"?"候補値・"+reasons.ORDER_AMBIGUOUS:reasons[field.reason]??field.reason??""};
 }
 if(typeof field.value==="object"){
  // VWAP displayed to four decimal places by exact half-up rounding, without changing stored rational.
  const n=BigInt(field.value.numerator),d=BigInt(field.value.denominator),rounded=(2n*n*10000n+d)/(2n*d),s=rounded.toString().padStart(5,"0");
  return {value:s.slice(0,-4)+"."+s.slice(-4)+" 円",note:"表示は小数第4位まで"};
 }
 const v=field.value;
 return {value:["first_price","last_price","high","low"].includes(key)?price(v):["volume","turnover","row_count"].includes(key)?group(v):String(v),note:""};
}
function initCSVInput({getSchema,getRaw,loadPacket,validate,limit}){
 let packet=null,staged=[],selectionVersion=0,busy=false;
 const status=s=>$("csv-state").textContent=s;
 function reset(){packet=null;$("csv-go-analysis").hidden=true;$("quote-summary").hidden=true;$("quote-values").replaceChildren();$("quote-state").textContent="";$("vwap-values").replaceChildren();$("vwap-state").textContent=""}
 function obs(){return packet?.observations.find(o=>o.id===$("quote-source").value)}
 function dates(){
  const o=obs(),days=new Set();
  for(const r of o?.data?.trades??[]){const t=Date.parse(r.trade_time??"");if(Number.isFinite(t))days.add(new Date(t+9*3600000).toISOString().slice(0,10))}
  $("quote-day").replaceChildren();for(const d of [...days].sort().reverse()){const x=el("option",d);x.value=d;$("quote-day").append(x)}
  render();renderVWAP();
 }
 function renderVWAP(){
  const root=$("vwap-values"),state=$("vwap-state"),preset=$("vwap-period").value;
  root.replaceChildren();state.textContent="";$("vwap-custom").hidden=preset!=="custom";
  const o=obs(),d=$("quote-day").value;if(!o||!d)return;
  try{
   const result=summarizeVWAP(o,d,preset,$("vwap-start").value,$("vwap-end").value),v=result.fields;
   const grid=el("div");grid.className="summary-grid";
   for(const [key,label] of [["vwap","指定期間VWAP（円）"],["volume","出来高（株）"],["row_count","約定行数"]]){
    const cell=el("div"),x=quoteDisplay(key,v[key],result);cell.className="quote-cell";cell.append(el("div",label),el("strong",x.value));if(x.note){const p=el("p",x.note);p.className="quote-note";cell.append(p)}grid.append(cell);
   }
   root.append(grid);state.textContent=result.range_label+" ｜ 収録行のみ・完全性未確認"+(result.unknown_time_rows?" ｜ 時刻不明行 "+result.unknown_time_rows:"");
  }catch(e){state.textContent="集計保留: "+e.message}
 }
 function render(){
  const root=$("quote-values");root.replaceChildren();
  const o=obs(),d=$("quote-day").value;if(!o||!d)return;
  try{
   const raw=$("quote-cutoff").value.trim();
   if(raw&&!/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(raw))throw Error("終了時刻は HH:MM:SS");
   const result=summarizeQuote(o,d,raw?d+"T"+raw+"+09:00":null);
   const labels={first_price:"最初の約定値（始値候補）",last_price:"最後の約定値（現在値候補）",high:"収録高値",low:"収録安値",volume:"収録出来高（株）",turnover:"収録売買代金（円）",vwap:"クォートVWAP（円）",row_count:"収録行数"};
   const grid=el("div");grid.className="summary-grid";
   for(const [k,v] of Object.entries(result.fields)){
    const cell=el("div"),d=quoteDisplay(k,v,result);cell.className="quote-cell";
    cell.append(el("div",labels[k]),el("strong",d.value));if(d.note){const p=el("p",d.note);p.className="quote-note";cell.append(p)}grid.append(cell);
   }
   root.append(grid);
   const quotes=packet.observations.filter(x=>x.kind==="quote"&&x.instrument_id===o.instrument_id&&x.market_time.value?.slice(0,10)===d);
   if(quotes.length){const h=el("details"),s=el("summary","同日付のクォート観測（集計時点・期間は要確認）");h.append(s);for(const q of quotes){h.append(el("p",q.id+" / "+q.market_time.value+" / "+(q.data.period_label??"期間不明")));const t=el("table");for(const k of ["last_price","open","high","low","volume","turnover","vwap","previous_close"]){if(!Object.hasOwn(q.data,k))continue;const tr=el("tr");tr.append(el("th",k),el("td",String(q.data[k]??"不明")));t.append(tr)}h.append(t)}root.append(h)}
   $("quote-state").textContent="観測行のみ / 完全性不明"+(result.unknown_time_rows?" / 時刻不明行 "+result.unknown_time_rows:"");
  }catch(e){$("quote-state").textContent="集計保留: "+e.message}
 }
 function setPacket(p){
  reset();packet=p;$("csv-go-analysis").hidden=!p.observations.some(o=>["trades","order_book"].includes(o.kind));const os=p.observations.filter(x=>x.kind==="trades"&&Array.isArray(x.data.trades));if(!os.length)return;
  $("quote-source").replaceChildren();for(const o of os){const x=el("option",o.id+" / "+o.instrument_id);x.value=o.id;$("quote-source").append(x)}
  $("quote-summary").hidden=false;$("quote-cutoff").value="";$("vwap-period").value="day";$("vwap-start").value="09:00:00";$("vwap-end").value="15:30:00";dates();
 }
 $("quote-source").onchange=dates;$("quote-day").onchange=()=>{render();renderVWAP()};$("quote-cutoff").onchange=render;
 $("vwap-period").onchange=renderVWAP;$("vwap-start").onchange=renderVWAP;$("vwap-end").onchange=renderVWAP;
 function showFields(){
  const csvs=staged.filter(x=>x.kind!=="json");
  $("csv-code-label").hidden=!csvs.length;
  $("csv-interval-label").hidden=!csvs.some(x=>x.kind==="intraday_bars");
  $("csv-role-label").hidden=$("csv-interval-label").hidden;
  $("csv-adjustment-label").hidden=!csvs.some(x=>x.kind!=="trades");
 }
 function clearSelection(){selectionVersion++;staged=[];$("csv-files").value="";$("csv-import").disabled=true;showFields();$("csv-selection").textContent="ファイルを選択してください。"}
 function ready(){$("csv-files").disabled=false;clearSelection()}
 $("csv-clear").onclick=()=>{if(!busy)clearSelection()};
 $("csv-files").onchange=async()=>{
  const version=++selectionVersion,files=Array.from($("csv-files").files??[]);staged=[];$("csv-import").disabled=true;showFields();
  $("csv-selection").textContent="ファイル形式を確認中…";status("");
  try{
   if(!getSchema())throw Error("検査エンジンの読み込み後に再選択してください");
   if(!files.length){clearSelection();return}
   const next=[];
   for(const f of files){
    if(f.size>limit)throw Error("5MB超過: "+f.name);
    if(/\.json$/i.test(f.name)){next.push({name:f.name,kind:"json",text:await f.text()});continue}
    if(!/\.csv$/i.test(f.name))throw Error("未対応ファイル: "+f.name);
    const {text,encoding}=decodeCSV(await f.arrayBuffer()),rows=parseCSV(text),{kind}=detectCSV(rows);
    next.push({name:f.name,kind,text,encoding,hint:filenameCode(f.name),rowCount:rows.length-1});
   }
   if(version!==selectionVersion)return;
   staged=next;showFields();
   const hints=[...new Set(next.map(x=>x.hint).filter(Boolean))];
   if(hints.length===1)$("csv-code").value=hints[0];
   if(hints.length>1)$("csv-code").value="";
   const names={trades:"ティック",daily_bars:"日足",intraday_bars:"分足",json:"補助JSON"};
   $("csv-selection").textContent=next.map(x=>x.name+"："+names[x.kind]+(x.rowCount?" "+x.rowCount+"行":"")).join(" / ")+"。設定を確認して「取り込む」を押してください。";
   $("csv-import").disabled=false;
  }catch(e){if(version===selectionVersion){status("ファイル確認失敗: "+e.message);$("csv-selection").textContent="対応形式のファイルを選び直してください。"}}
 };
 $("csv-import").onclick=()=>{
  if(busy||!staged.length)return;
  const raw=getRaw(),schema=getSchema(),code=$("csv-code").value.trim().toUpperCase();
  busy=true;$("csv-import").disabled=true;$("csv-files").disabled=true;status("取り込み中…");
  try{
   if(!schema)throw Error("検査エンジン未準備");
   let p=raw.trim()?JSON.parse(raw):null;
   if(p&&!validate(p,schema).ok)throw Error("既存のJSONが不正です。詳細で訂正するか、読み込み済みデータを消去してください");
   const checks=[];
   for(const f of staged.filter(x=>x.kind==="json")){
    const q=JSON.parse(f.text);if(!validate(q,schema).ok)throw Error("JSON検査失敗: "+f.name);
    p=mergePackets(p,q);checks.push(f.name+" (JSON)");
   }
   for(const f of staged.filter(x=>x.kind!=="json")){
    const chosen=code||f.hint;if(!chosen)throw Error("銘柄コードを入力してください: "+f.name);
    if(f.hint&&code&&f.hint!==code)throw Error("入力コードとファイル名が不一致: "+f.name);
    const candidates=(p?.instruments??[]).filter(i=>i.code===chosen&&i.venue==="XTKS"&&i.currency==="JPY"&&i.quantity_unit==="share");
    if(candidates.length>1)throw Error("銘柄IDが複数あります: "+chosen);
    let i=1;while(p?.sources.some(s=>s.id==="csv"+i)||p?.observations.some(o=>o.id==="csv"+i+".data"))i++;
    const x=importCSV(f.text,{name:f.name,code:chosen,instrument:candidates[0],sourceId:"csv"+i,interval:Number($("csv-interval").value),timeRole:$("csv-role").value,adjustment:$("csv-adjustment").value,encoding:f.encoding});
    p=combineCSV(p,[x]);checks.push(f.name+" "+x.rowCount+"行 ("+x.kind+")");
   }
   const out=JSON.stringify(p),v=validate(p,schema);
   if(out.length>limit)throw Error("統合後の内部データが5MB上限を超えました");
   if(!v.ok)throw Error("統合検査失敗: "+v.errors.slice(0,3).map(x=>x.path+" "+x.message).join(" / "));
   if(getRaw()!==raw)throw Error("処理中に入力が変更されたため中止");
   if(loadPacket(out)!==true)throw Error("取り込み後の画面初期化または検査に失敗");
   clearSelection();status("取り込み完了: "+checks.join(" / ")+"。JSONの入力は不要です。");
  }catch(e){status("取り込み失敗: "+e.message)}
  finally{busy=false;$("csv-files").disabled=false;$("csv-import").disabled=!staged.length}
 };
 return {reset,setPacket,ready};
}
export {initCSVInput,quoteDisplay};
