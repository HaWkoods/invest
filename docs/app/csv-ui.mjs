import {parseCSV,detectCSV,decodeCSV,filenameCode,importCSV,combineCSV,mergePackets} from "./csv-import.mjs";
import {summarizeQuote} from "./quote-summary.mjs";
const $=id=>document.getElementById(id),el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e};
function initCSVInput({getSchema,getRaw,loadPacket,validate,limit}){
 let packet=null;
 const status=s=>$("csv-state").textContent=s;
 function reset(){packet=null;$("quote-summary").hidden=true;$("quote-values").replaceChildren();$("quote-state").textContent=""}
 function obs(){return packet?.observations.find(o=>o.id===$("quote-source").value)}
 function dates(){
  const o=obs(),days=new Set();
  for(const r of o?.data?.trades??[]){const t=Date.parse(r.trade_time??"");if(Number.isFinite(t))days.add(new Date(t+9*3600000).toISOString().slice(0,10))}
  $("quote-day").replaceChildren();for(const d of [...days].sort().reverse()){const x=el("option",d);x.value=d;$("quote-day").append(x)}
  render();
 }
 function render(){
  const root=$("quote-values");root.replaceChildren();
  const o=obs(),d=$("quote-day").value;if(!o||!d)return;
  try{
   const raw=$("quote-cutoff").value.trim();
   if(raw&&!/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(raw))throw Error("終了時刻は HH:MM:SS");
   const result=summarizeQuote(o,d,raw?d+"T"+raw+"+09:00":null);
   const labels={first_price:"最初の約定値（始値候補）",last_price:"最後の約定値（現在値候補）",high:"収録高値",low:"収録安値",volume:"収録出来高（株）",turnover:"収録売買代金（円）",vwap:"収録VWAP（円）",row_count:"収録行数"};
   const grid=el("div");grid.className="summary-grid";
   for(const [k,v] of Object.entries(result.fields)){
    const cell=el("div"),value=v.value===null?"—":typeof v.value==="object"?v.value.decimal:v.value;
    cell.append(el("div",labels[k]),el("strong",value));if(v.reason)cell.append(el("p",v.reason));grid.append(cell);
   }
   root.append(grid);
   if(result.first_candidates.length>1||result.last_candidates.length>1)root.append(el("p","最初の価格候補: "+result.first_candidates.join(", ")+" / 最後の価格候補: "+result.last_candidates.join(", ")));
   const quotes=packet.observations.filter(x=>x.kind==="quote"&&x.instrument_id===o.instrument_id&&x.market_time.value?.slice(0,10)===d);
   if(quotes.length){const h=el("details"),s=el("summary","同日付のクォート観測（集計時点・期間は要確認）");h.append(s);for(const q of quotes){h.append(el("p",q.id+" / "+q.market_time.value+" / "+(q.data.period_label??"期間不明")));const t=el("table");for(const k of ["last_price","open","high","low","volume","turnover","vwap","previous_close"]){if(!Object.hasOwn(q.data,k))continue;const tr=el("tr");tr.append(el("th",k),el("td",String(q.data[k]??"不明")));t.append(tr)}h.append(t)}root.append(h)}
   $("quote-state").textContent="観測行のみ / 完全性不明"+(result.unknown_time_rows?" / 時刻不明行 "+result.unknown_time_rows:"");
  }catch(e){$("quote-state").textContent="集計保留: "+e.message}
 }
 function setPacket(p){
  reset();packet=p;const os=p.observations.filter(x=>x.kind==="trades"&&Array.isArray(x.data.trades));if(!os.length)return;
  $("quote-source").replaceChildren();for(const o of os){const x=el("option",o.id+" / "+o.instrument_id);x.value=o.id;$("quote-source").append(x)}
  $("quote-summary").hidden=false;$("quote-cutoff").value="";dates();
 }
 $("quote-source").onchange=dates;$("quote-day").onchange=render;$("quote-cutoff").onchange=render;
 $("csv-files").onchange=async()=>{
  const files=Array.from($("csv-files").files??[]);if(!files.length)return;
  const raw=getRaw();$("csv-files").disabled=true;status("資料を検査中…");
  try{
   const schema=getSchema();if(!schema)throw Error("Schemaの読込後に再試行してください");
   let p=raw.trim()?JSON.parse(raw):null;
   if(p&&!validate(p,schema).ok)throw Error("既存のJSONを先に検査してください");
   const checks=[];const code=$("csv-code").value.trim().toUpperCase();
   // Process JSON first so CSV imports can match an existing instrument ID and lot size.
   for(const f of files.filter(x=>/\.json$/i.test(x.name))){
    if(f.size>limit)throw Error("5MBを超える入力: "+f.name);
    const q=JSON.parse(await f.text());if(!validate(q,schema).ok)throw Error("JSON検査失敗: "+f.name);
    p=mergePackets(p,q);checks.push(f.name+" (JSON)");
   }
   for(const f of files.filter(x=>!/\.json$/i.test(x.name))){
    if(!/\.csv$/i.test(f.name)||f.size>limit)throw Error("未対応ファイルまたは5MB超過: "+f.name);
    const {text,encoding}=decodeCSV(await f.arrayBuffer());
    const hint=filenameCode(f.name),chosen=code||hint;
    if(!chosen)throw Error("銘柄コードを入力してください: "+f.name);
    if(!code&&!confirm("ファイル名の銘柄 "+chosen+"（東証・円・株・JST）で取り込みますか？"))throw Error("取り込みを中止しました");
    const candidates=(p?.instruments??[]).filter(i=>i.code===chosen&&i.venue==="XTKS"&&i.currency==="JPY"&&i.quantity_unit==="share");
    if(candidates.length>1)throw Error("銘柄IDが複数あります: "+chosen);
    let i=1;while(p?.sources.some(s=>s.id==="csv"+i)||p?.observations.some(o=>o.id==="csv"+i+".data"))i++;
    const x=importCSV(text,{name:f.name,code:chosen,instrument:candidates[0],sourceId:"csv"+i,interval:Number($("csv-interval").value),timeRole:$("csv-role").value,adjustment:$("csv-adjustment").value,encoding});
    p=combineCSV(p,[x]);checks.push(f.name+" "+x.rowCount+"行 ("+x.kind+")");
   }
   const out=JSON.stringify(p),v=validate(p,schema);
   if(out.length>limit)throw Error("統合後のJSONが5MB上限を超えました");
   if(!v.ok)throw Error("統合検査失敗: "+v.errors.slice(0,3).map(x=>x.path+" "+x.message).join(" / "));
   if(getRaw()!==raw)throw Error("処理中に入力が変更されたため中止");
   loadPacket(out);status("追加完了: "+checks.join(" / ")+"。観測ごとに保持し、重複約定は合算しません。");
  }catch(e){status("追加中止（既存入力は維持）: "+e.message)}
  finally{$("csv-files").disabled=false;$("csv-files").value=""}
 };
 return {reset,setPacket};
}
export {initCSVInput};
