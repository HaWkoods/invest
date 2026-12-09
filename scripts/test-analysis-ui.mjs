import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {registry} from "../docs/app/feature-registry.mjs";
const read=p=>readFileSync(new URL("../docs/app/"+p,import.meta.url),"utf8");
function smoke(source,registry,sample,html,app,assert){
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
 class Node{constructor(tag="div"){this.tag=tag;this.children=[];this.style={};this.value="";this.checked=false;this.hidden=false;this.disabled=false;this.textContent=""}append(...xs){this.children.push(...xs);if(this.tag==="select"&&this.children.length&&!this.value)this.value=this.children[0].value}replaceChildren(...xs){this.children=[];if(this.tag==="select")this.value="";this.append(...xs)}addEventListener(){}setAttribute(k,v){this[k]=v}querySelectorAll(){const out=[];const visit=n=>{if(n?.tag==="input"&&n.checked)out.push(n);for(const x of n?.children||[])visit(x)};visit(this);return out}}
 const nodes=Object.fromEntries(ids.map(id=>[id,new Node(id==="analysis-observation"?"select":"div")]));
 for(const [id,v] of [["analysis-width","60"],["analysis-depth","2"],["analysis-age","30"]])nodes[id].value=v;
 const document={getElementById:id=>nodes[id],createElement:tag=>{const x=new Node(tag);Object.defineProperty(x,"id",{set:v=>nodes[v]=x});return x},createElementNS:(ns,tag)=>new Node(tag),createTextNode:text=>({textContent:text})};
 let posted,active,saved,ctl;
 class Worker{constructor(){active=this}terminate(){this.terminated=true}postMessage(x){posted=x}}
 class URL{constructor(path,base){this.path=path;this.base=base}}
 const api=new Function("registry","document","Worker","URL","fetch","confirm",source.replace(/^import[^\n]*\n/gm,"").replace("import.meta.url",'"https://example.test/app/analysis-ui.mjs"').replace(/export \{([^}]+)\};/,"return {$1};"))(registry,document,Worker,URL,async()=>({ok:true,text:async()=>JSON.stringify(sample)}),()=>true);
 let n=0;const test=(name,f)=>{try{f();n++}catch(e){throw Error(name+": "+e.message)}};
 test("unique IDs",()=>assert(ids.length===new Set(ids).size));
 test("app hook",()=>assert(app.includes("analysis.setPacket(p)")&&app.includes("analysis.reset()")));
 test("literal UI IDs",()=>{for(const m of source.matchAll(/\$\("([^"]+)"\)/g))assert(nodes[m[1]],m[1])});
 test("initialization",()=>{ctl=api.initAnalysis({getSchema:()=>({}),loadPacket:t=>ctl.setPacket(JSON.parse(t)),hasInput:()=>false,save:(text,name)=>saved={text,name}});assert(typeof nodes["analysis-sample-top"].onclick==="function")});
 test("packet selection",()=>{ctl.setPacket(sample);assert(!nodes.analysis.hidden&&nodes["analysis-observation"].value==="tr1"&&!nodes["analysis-trades"].hidden)});
 test("requires confirmation",()=>{nodes["analysis-run"].onclick();assert(nodes["analysis-status"].textContent.includes("確認")&&!posted)});
 test("settings",()=>{nodes["analysis-confirm"].checked=true;nodes["analysis-full"].checked=true;nodes["analysis-segments"].value="2026-12-09T09:00:00+09:00,2026-12-09T10:00:00+09:00";nodes["analysis-run"].onclick();assert(posted?.settings.compact_provenance===true,nodes["analysis-status"].textContent);assert(posted.settings.coverage_ranges.length===1&&posted.requests.includes("oscillator.macd"))});
 test("render and save",()=>{active.onmessage({data:{ok:true,results:[{feature_id:"book.spread",result_id:"result:book.spread",dataset_kind:"synthetic",value:{decimal:"1",numerator:"1",denominator:"1"},unit:"JPY/share",value_scope:"snapshot",reasons:[]}],settings:{mode:"exploratory"},requests:["book.spread"],input_packet_ref:"synthetic:test"}});assert(!nodes["analysis-output"].hidden&&!nodes["analysis-download"].disabled,nodes["analysis-status"].textContent);nodes["analysis-download"].onclick();assert(saved.name==="invest-derived.json"&&JSON.parse(saved.text).results.length===1)});
 test("invalidation",()=>{ctl.reset();assert(nodes.analysis.hidden&&nodes["analysis-download"].disabled)});
 test("board cancel",()=>{ctl.setPacket(sample);nodes["analysis-observation"].value="book1";nodes["analysis-observation"].onchange();assert(nodes["analysis-trades"].hidden&&!nodes["analysis-book"].hidden);nodes["analysis-run"].onclick();assert(posted.settings.observation_id==="book1");const w=active;nodes["analysis-cancel"].onclick();assert(w.terminated&&nodes["analysis-download"].disabled)});
 test("cutoff",()=>assert(api.displayEnd([{elapsed:"ended"},{elapsed:"ongoing"},{elapsed:"future"}])===2));
 test("approximate label",()=>assert(api.display({kind:"approximate",number:.2}).startsWith("≈")));
 test("invalid session",()=>{let bad=false;try{api.parseSegments("2026-12-09,2026-12-10")}catch{bad=true}assert(bad)});

 const csv=JSON.parse(JSON.stringify(sample));csv.dataset_kind="observed";csv.analysis_as_of=null;csv.observations=csv.observations.filter(o=>o.kind==="trades");csv.sources.forEach(s=>{s.kind="csv"});
 csv.observations[0].available_at=null;csv.observations[0].data.coverage="unknown";
 const o=csv.observations[0];o.data.trades.push({...o.data.trades[0],trade_time:"2026-12-08T09:00:01+09:00"});
 test("quick workflow by default",()=>{ctl.setPacket(csv);assert(nodes["analysis-workflow"].value==="quick"&&!nodes["analysis-workflow"].disabled);assert(nodes["analysis-manual"].hidden&&!nodes["analysis-advanced"].open);assert(nodes["analysis-day"].value==="2026-12-09");assert(nodes["analysis-quick-note"].textContent.includes("未確認"))});
 test("quick run without confirmation",()=>{assert(!nodes["analysis-confirm"].checked);nodes["analysis-run"].onclick();assert(posted.settings.workflow==="quick",nodes["analysis-status"].textContent);assert(posted.settings.mode==="exploratory"&&posted.settings.series_scope==="observed_rows"&&posted.settings.coverage_ranges.length===0);assert(posted.settings.time_basis.includes("assumption")&&posted.settings.segments.every(s=>s.basis.includes("unverified")));assert(o.available_at===null&&csv.analysis_as_of===null)});
 test("date choice changes time range and cutoff",()=>{nodes["analysis-day"].value="2026-12-08";nodes["analysis-day"].onchange();nodes["analysis-run"].onclick();assert(posted.settings.analysis_as_of==="2026-12-08T00:00:02Z");assert(posted.settings.segments.every(s=>s.start.startsWith("2026-12-08")))});
 test("manual mode retains original confirmation",()=>{nodes["analysis-workflow"].value="manual";nodes["analysis-workflow"].onchange();assert(nodes["analysis-advanced"].open&&!nodes["analysis-manual"].hidden);nodes["analysis-run"].onclick();assert(nodes["analysis-status"].textContent.includes("確認"))});
 test("uncertain time excludes quick mode",()=>{const q=JSON.parse(JSON.stringify(csv));q.observations[0].data.trades[0].trade_time=null;ctl.setPacket(q);assert(nodes["analysis-workflow"].value==="manual"&&nodes["analysis-workflow"].disabled)});
 test("quick settings reject invalid date",()=>{let bad=false;try{api.quickSettings(csv,o,"2020-01-01",60)}catch{bad=true}assert(bad)});
 return n;
}
console.log("OK "+smoke(read("analysis-ui.mjs"),registry,JSON.parse(read("analysis-sample.json")),read("index.html"),read("app.mjs"),assert.ok)+" mock UI tests");
