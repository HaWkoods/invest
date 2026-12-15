import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import * as I from "../docs/app/csv-import.mjs";
import * as Q from "../docs/app/quote-summary.mjs";
import * as V from "../docs/app/validator.mjs";
import * as N from "../docs/app/analysis-ui.mjs";
const read=p=>readFileSync(new URL("../docs/app/"+p,import.meta.url),"utf8");
async function testCSVUI(ui,html,I,Q,V,schema,N,assert){
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]);
 class Node{constructor(tag="div"){this.tag=tag;this.children=[];this.value="";this.hidden=false;this.disabled=false;this.textContent="";this.files=[]}append(...xs){this.children.push(...xs);if(this.tag==="select"&&this.children.length&&!this.value)this.value=this.children[0].value}replaceChildren(...xs){this.children=[];if(this.tag==="select")this.value="";this.append(...xs)}}
 const nodes=Object.fromEntries(ids.map(id=>[id,new Node(["quote-source","quote-day"].includes(id)?"select":"div")]));
 nodes["csv-interval"].value="60";nodes["csv-adjustment"].value="unknown";
 const document={getElementById:id=>nodes[id],createElement:tag=>new Node(tag)};
 // Byte decoding is covered separately; UI test uses decoded text as a fixture.
 const csv="日付,時間 ,約定値,出来高\n2026/12/09,09:00:00,315,100\n2026/12/09,09:01:00,316,200\n2026/12/09,09:01:00,316,200";
 const mockDecode=bytes=>({text:bytes,encoding:"utf-8"});
 const api=new Function("document","parseCSV","detectCSV","decodeCSV","filenameCode","importCSV","combineCSV","mergePackets","summarizeQuote","summarizeVWAP",ui.replace(/^import[^\n]*\n/gm,"").replace("export {initCSVInput,quoteDisplay};","return initCSVInput;"))(document,I.parseCSV,I.detectCSV,mockDecode,I.filenameCode,I.importCSV,I.combineCSV,I.mergePackets,Q.summarizeQuote,Q.summarizeVWAP);
 let raw="",loaded=null,ctl,count=0;
 const test=async(name,fn)=>{try{await fn();count++}catch(e){throw Error(name+": "+e.message)}};
 ctl=api({getSchema:()=>schema,getRaw:()=>raw,loadPacket:text=>{const p=JSON.parse(text);if(!V.validate(p,schema).ok)return false;raw=text;loaded=p;ctl.setPacket(p);return true},validate:V.validate,limit:5000000});
 await test("ready",()=>{ctl.ready();assert(!nodes["csv-files"].disabled&&nodes["csv-import"].disabled)});
 await test("tick selection hides OHLC settings",async()=>{nodes["csv-files"].files=[{name:"TickChart(3415)20261210.csv",size:csv.length,arrayBuffer:async()=>csv}];await nodes["csv-files"].onchange();assert(nodes["csv-code"].value==="3415");assert(!nodes["csv-code-label"].hidden&&nodes["csv-interval-label"].hidden&&nodes["csv-role-label"].hidden&&nodes["csv-adjustment-label"].hidden);assert(!nodes["csv-import"].disabled&&raw==="")});
 await test("empty JSON import succeeds",()=>{nodes["csv-import"].onclick();assert(loaded?.observations[0].data.trades.length===3,nodes["csv-state"].textContent);assert(loaded.observations[0].data.trades[1].price===loaded.observations[0].data.trades[2].price);assert(!nodes["quote-summary"].hidden&&!nodes["csv-go-analysis"].hidden);assert(nodes["csv-state"].textContent.includes("JSONの入力は不要"))});
 await test("CSV analysis defaults",()=>{const d=N.csvAnalysisDefaults(loaded,loaded.observations[0]);assert(d.asOf==="2026-12-09T00:01:01Z"&&d.day==="2026-12-09"&&d.scope==="observed_rows");assert(loaded.analysis_as_of===null&&loaded.observations[0].available_at===null)});
 await test("daily fields conditional",async()=>{nodes["csv-files"].files=[{name:"DayChart(3415).csv",size:100,arrayBuffer:async()=>"日付,始値,高値,安値,終値,出来高\n2026/12/09,315,319,315,318,100"}];await nodes["csv-files"].onchange();assert(!nodes["csv-adjustment-label"].hidden&&nodes["csv-role-label"].hidden)});
 await test("intraday fields conditional",async()=>{nodes["csv-files"].files=[{name:"minute.csv",size:100,arrayBuffer:async()=>"日付,時間,始値,高値,安値,終値,出来高\n2026/12/09,09:01,315,319,315,318,100"}];await nodes["csv-files"].onchange();assert(!nodes["csv-role-label"].hidden&&!nodes["csv-interval-label"].hidden)});
 await test("failed import preserves existing raw",()=>{const before=raw;nodes["csv-import"].onclick();assert(raw===before&&nodes["csv-state"].textContent.includes("失敗"))});
 await test("optional JSON not required",()=>{assert(html.includes('<details id="json-advanced">')&&html.includes('id="csv-import"'))});
 return count;
}
console.log("OK "+await testCSVUI(read("csv-ui.mjs"),read("index.html"),I,Q,V,JSON.parse(read("market-observation.schema.json")),N,assert.ok)+" mock UI tests");
