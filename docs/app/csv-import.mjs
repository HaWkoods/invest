// CSV is an observation source, not a quote or derived series.
function parseCSV(text){
 if(typeof text!=="string")throw Error("CSV text required");
 text=text.replace(/^\uFEFF/,"");
 const rows=[];let row=[],v="",quoted=false,closed=false;
 const push=()=>{row.push(v);v="";closed=false};
 const line=()=>{push();rows.push(row);row=[]};
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(quoted){if(c==='"'){if(text[i+1]==='"'){v+='"';i++}else{quoted=false;closed=true}}else v+=c;continue}
  if(c===","){push();continue}
  if(c==="\r"||c==="\n"){if(c==="\r"&&text[i+1]==="\n")i++;line();continue}
  if(closed)throw Error("Unexpected text after closing quote at record "+(rows.length+1));
  if(c==='"'){if(v!=="")throw Error("Unexpected quote");quoted=true}else v+=c;
 }
 if(quoted)throw Error("Unclosed CSV quote");
 if(row.length||v!==""||closed)line();
 if(rows.length<2)throw Error("CSV has no data rows");
 return rows;
}
const aliases={date:["日付","年月日","date"],time:["時間","時刻","time"],price:["約定値","約定価格","price"],volume:["出来高","volume"],open:["始値","open"],high:["高値","high"],low:["安値","low"],close:["終値","close"]};
function detectCSV(rows){
 const header=rows[0].map(s=>s.trim().toLowerCase());
 if(new Set(header).size!==header.length)throw Error("Duplicate CSV header");
 const map={};for(const [k,vs] of Object.entries(aliases)){const indices=header.flatMap((v,i)=>vs.includes(v)?[i]:[]);if(indices.length>1)throw Error("Ambiguous column: "+k);if(indices.length)map[k]=indices[0]}
 const has=ks=>ks.every(k=>Object.hasOwn(map,k));
 const tick=has(["date","time","price","volume"]),bar=has(["date","open","high","low","close","volume"]);
 if(tick===bar)throw Error("Unsupported or ambiguous CSV header");
 const kind=tick?"trades":Object.hasOwn(map,"time")?"intraday_bars":"daily_bars";
 const used=tick?["date","time","price","volume"]:["date","open","high","low","close","volume",...(kind==="intraday_bars"?["time"]:[])];
 const extra=header.filter((_,i)=>!used.some(k=>map[k]===i));
 if(extra.length)throw Error("Unmapped columns: "+extra.join(", ")+" (no silent column loss)");
 return {kind,map};
}
function decodeCSV(bytes){
 const b=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
 for(const enc of ["utf-8","shift_jis"]){try{const text=new TextDecoder(enc,{fatal:true}).decode(b);detectCSV(parseCSV(text));return {text,encoding:enc}}catch{}}
 throw Error("Unsupported CSV encoding or columns (UTF-8 / Shift-JIS; date,time,price,volume or OHLCV)");
}
function date(s){
 const m=/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(s.trim());
 if(!m)throw Error("Invalid date: "+s);
 const d=m[1]+"-"+m[2].padStart(2,"0")+"-"+m[3].padStart(2,"0"),t=Date.parse(d+"T00:00:00Z");
 if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==d)throw Error("Invalid date: "+s);
 return d;
}
function clock(s){
 const m=/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s.trim());
 if(!m||+m[1]>23||+m[2]>59||+(m[3]??0)>59)throw Error("Invalid time: "+s);
 return m[1].padStart(2,"0")+":"+m[2]+":"+(m[3]??"00");
}
function dec(s,quantity=false){
 s=s.trim();if(["","-","--","―","－"].includes(s))return null;
 if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(s))throw Error("Invalid number: "+s);
 s=s.replaceAll(",","").replace(/^0+(?=\d)/,"");
 if(quantity){if(!/^\d+$/.test(s)||!Number.isSafeInteger(Number(s)))throw Error("Invalid quantity: "+s);return Number(s)}
 if(!/[1-9]/.test(s)||s.length>80)throw Error("Invalid positive price: "+s);
 return s;
}
function filenameCode(name){return /(?:TickChart|DayChart|DailyChart|Chart)\(([0-9A-Z]{4})\)/i.exec(name)?.[1]?.toUpperCase()??null}
function importCSV(text,{name="input.csv",code,venue="XTKS",instrument=null,sourceId="csv1",interval=null,timeRole=null,encoding="unknown",adjustment="unknown"}={}){
 const rows=parseCSV(text),{kind,map}=detectCSV(rows),hint=filenameCode(name);
 if(!/^[0-9A-Z]{4}$/.test(code??"")||hint&&hint!==code)throw Error("Confirm instrument code (filename mismatch or invalid code)");
 if(venue!=="XTKS")throw Error("Initial importer supports Tokyo market / JST only");
 if(instrument&&(instrument.code!==code||instrument.venue!==venue||instrument.currency!=="JPY"||instrument.quantity_unit!=="share"))throw Error("Instrument identity or units mismatch");
 if(kind==="intraday_bars"&&(!Number.isSafeInteger(interval)||interval<1||interval>86400||!["start","end"].includes(timeRole)))throw Error("Intraday bars require explicit interval seconds and timestamp role");
 if(!["unknown","raw","split_adjusted","total_return_adjusted"].includes(adjustment))throw Error("Invalid adjustment");
 const notes=[],data=[],missing=(path,raw)=>notes.push({path,status:"not_provided",raw});
 const num=(r,k,path,q=false)=>{const v=dec(r[map[k]],q);if(v===null)missing(path,r[map[k]]);return v};
 let second=true;
 for(let i=1;i<rows.length;i++){
  const r=rows[i],j=i-1;
  if(r.length!==rows[0].length)throw Error("CSV record "+(i+1)+": wrong column count");
  try{
   const d=date(r[map.date]);
   if(kind==="trades"){
    if(!/^\d{1,2}:\d{2}:\d{2}$/.test(r[map.time].trim()))throw Error("Tick times require explicit seconds");
    const path="/trades/"+j;
    data.push({trade_time:d+"T"+clock(r[map.time])+"+09:00",price:num(r,"price",path+"/price"),quantity:num(r,"volume",path+"/quantity",true),aggressor_side:"unknown",sequence_id:null});
   }else{
    const path="/bars/"+j;let start=d,end=null;
    if(kind==="intraday_bars"){const stamp=Date.parse(d+"T"+clock(r[map.time])+"+09:00");const a=timeRole==="start"?stamp:stamp-interval*1000,b=a+interval*1000;start=new Date(a).toISOString();end=new Date(b).toISOString()}
    else missing(path+"/end",null);
    data.push({start,end,open:num(r,"open",path+"/open"),high:num(r,"high",path+"/high"),low:num(r,"low",path+"/low"),close:num(r,"close",path+"/close"),volume:num(r,"volume",path+"/volume",true),is_complete:null});missing(path+"/is_complete",null);
   }
  }catch(e){throw Error("CSV record "+(i+1)+": "+e.message)}
 }
 const ins=instrument??{id:"XTKS:"+code,code,venue,currency:"JPY",quantity_unit:"share",lot_size:null};
 const source={id:sourceId,kind:"csv",label:name+" ["+encoding+"; JST; input rows="+data.length+"]",captured_at:null,received_at:null,delay:"unknown"};
 const observation={id:sourceId+".data",kind:kind==="trades"?"trades":"bars",instrument_id:ins.id,source_ids:[sourceId],market_time:{value:null,precision:"unknown",basis:"unknown",raw:null},available_at:null,data:kind==="trades"?{coverage:"unknown",trades:data}:{interval:kind==="daily_bars"?"trading_day":"PT"+interval+"S",adjustment,bars:data},field_notes:notes};
 return {instrument:ins,source,observation,kind,rowCount:data.length};
}
function combineCSV(base,imports){
 const p=base?JSON.parse(JSON.stringify(base)):{schema_version:"0.1",dataset_kind:"observed",analysis_as_of:null,instruments:[],sources:[],observations:[]};
 if(p.dataset_kind!=="observed")throw Error("Separate observed and synthetic packets");
 for(const x of imports){
  const ins=p.instruments.find(i=>i.id===x.instrument.id);
  if(ins&&["code","venue","currency","quantity_unit"].some(k=>ins[k]!==x.instrument[k]))throw Error("Instrument mismatch");
  if(!ins)p.instruments.push(x.instrument);
  if(p.sources.some(s=>s.id===x.source.id)||p.observations.some(o=>o.id===x.observation.id))throw Error("Duplicate import ID");
  p.sources.push(x.source);p.observations.push(x.observation);
 }
 return p;
}
function mergePackets(base,incoming){
 if(!base)return JSON.parse(JSON.stringify(incoming));
 if(base.dataset_kind!==incoming.dataset_kind||base.dataset_kind==="mixed")throw Error("Separate observed and synthetic packets");
 const p=JSON.parse(JSON.stringify(base)),q=JSON.parse(JSON.stringify(incoming)),map=new Map(),sources=new Map();
 const free=(id,used)=>{let k=id,i=1;while(used.has(k))k=id+"."+i++;used.add(k);return k};
 const ii=new Set(p.instruments.map(x=>x.id)),ss=new Set(p.sources.map(x=>x.id)),oo=new Set(p.observations.map(x=>x.id));
 for(const x of q.instruments){
  const candidates=x.code&&x.venue&&x.currency&&x.quantity_unit?p.instruments.filter(y=>["code","venue","currency","quantity_unit"].every(k=>y[k]===x[k])):[];
  if(candidates.length>1)throw Error("Ambiguous instrument identity");
  if(candidates.length===1){const y=candidates[0];if(x.lot_size!==null&&y.lot_size!==null&&x.lot_size!==y.lot_size)throw Error("Conflicting lot size");if(y.lot_size===null)y.lot_size=x.lot_size;map.set(x.id,y.id)}
  else{const id=free(x.id,ii);map.set(x.id,id);p.instruments.push({...x,id})}
 }
 for(const x of q.sources){const id=free(x.id,ss);sources.set(x.id,id);p.sources.push({...x,id})}
 for(const x of q.observations)p.observations.push({...x,id:free(x.id,oo),instrument_id:x.instrument_id===null?null:map.get(x.instrument_id),source_ids:x.source_ids.map(i=>sources.get(i))});
 // Different packet cutoffs are not silently reconciled.
 if(p.analysis_as_of!==q.analysis_as_of)p.analysis_as_of=null;
 return p;
}
export {parseCSV,detectCSV,decodeCSV,filenameCode,importCSV,combineCSV,mergePackets};
