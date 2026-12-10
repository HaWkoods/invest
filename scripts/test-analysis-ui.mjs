import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {registry} from "../docs/app/feature-registry.mjs";
import {theoryOptions,theorySummary} from "../docs/app/theory-ui-helpers.mjs";
const read=p=>readFileSync(new URL("../docs/app/"+p,import.meta.url),"utf8");
async function smoke(source,registry,sample,html,app,assert,theoryOptions,theorySummary){
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
 class Node{constructor(tag="div"){this.tag=tag;this.children=[];this.style={};this.value="";this.checked=false;this.hidden=false;this.disabled=false;this.textContent=""}append(...xs){this.children.push(...xs);if(this.tag==="select"&&this.children.length&&!this.value)this.value=this.children[0].value}replaceChildren(...xs){this.children=[];if(this.tag==="select")this.value="";this.append(...xs)}addEventListener(){}setAttribute(k,v){this[k]=v}querySelectorAll(){const out=[];const visit=n=>{if(n?.tag==="input"&&n.checked)out.push(n);for(const x of n?.children||[])visit(x)};visit(this);return out}}
 const nodes=Object.fromEntries(ids.map(id=>[id,new Node(id==="analysis-observation"?"select":"div")]));
 for(const [id,v] of [["analysis-width","60"],["analysis-depth","2"],["analysis-age","30"]])nodes[id].value=v;
 const document={getElementById:id=>nodes[id],createElement:tag=>{const x=new Node(tag);Object.defineProperty(x,"id",{set:v=>nodes[v]=x});return x},createElementNS:(ns,tag)=>new Node(tag),createTextNode:text=>({textContent:text})};
 let posted,active,saved,ctl,stored=null,failArchive=false;
 const archive=async(mode,entry)=>{if(failArchive)throw Error('quota');if(mode==='get')return stored;if(mode==='put')stored=JSON.parse(JSON.stringify(entry));if(mode==='delete')stored=null;};
 class Worker{constructor(){active=this}terminate(){this.terminated=true}postMessage(x){posted=x}}
 class URL{constructor(path,base){this.path=path;this.base=base}}
 const api=new Function("registry","document","Worker","URL","fetch","confirm","theoryOptions","theorySummary",source.replace(/^import[^\n]*\n/gm,"").replace("import.meta.url",'"https://example.test/app/analysis-ui.mjs"').replace(/export \{([^}]+)\};/,"return {$1};"))(registry,document,Worker,URL,async()=>({ok:true,text:async()=>JSON.stringify(sample)}),()=>true,theoryOptions,theorySummary);
 let n=0;const test=(name,f)=>{try{f();n++}catch(e){throw Error(name+": "+e.message)}};
 test("unique IDs",()=>assert(ids.length===new Set(ids).size));
 test("app hook",()=>assert(app.includes("analysis.setPacket(p)")&&app.includes("analysis.reset()")));
 test("literal UI IDs",()=>{for(const m of source.matchAll(/\$\("([^"]+)"\)/g))assert(nodes[m[1]],m[1])});
 test("initialization",()=>{ctl=api.initAnalysis({getSchema:()=>({}),loadPacket:t=>ctl.setPacket(JSON.parse(t)),hasInput:()=>false,save:(text,name)=>saved={text,name},archive});assert(typeof nodes["analysis-sample-top"].onclick==="function")});
 test("packet selection",()=>{ctl.setPacket(sample);assert(!nodes.analysis.hidden&&nodes["analysis-observation"].value==="tr1"&&!nodes["analysis-trades"].hidden)});
 test("requires confirmation",()=>{nodes["analysis-run"].onclick();assert(nodes["analysis-status"].textContent.includes("確認")&&!posted)});
 test("settings",()=>{nodes["analysis-confirm"].checked=true;nodes["analysis-full"].checked=true;nodes["analysis-segments"].value="2026-12-09T09:00:00+09:00,2026-12-09T10:00:00+09:00";nodes["analysis-run"].onclick();assert(posted?.settings.compact_provenance===true,nodes["analysis-status"].textContent);assert(posted.settings.coverage_ranges.length===1&&posted.requests.includes("oscillator.macd"))});
 test("render and save",()=>{active.onmessage({data:{ok:true,results:[{feature_id:"book.spread",result_id:"result:book.spread",dataset_kind:"synthetic",quality:"defined",value:{decimal:"1",numerator:"1",denominator:"1"},unit:"JPY/share",value_scope:"snapshot",reasons:[]}],settings:{mode:"exploratory"},requests:["book.spread"],input_packet_ref:"synthetic:test"}});assert(!nodes["analysis-output"].hidden&&!nodes["analysis-download"].disabled,nodes["analysis-status"].textContent);nodes["analysis-download"].onclick();assert(saved.name==="invest-derived.json"&&JSON.parse(saved.text).results.length===1)});
 
 await nodes["analysis-archive-download"].onclick();
 test("saved full bundle",()=>{assert(stored?.bundle.results.length===1&&stored.bundle.input_packet_ref==="synthetic:test");assert(JSON.parse(saved.text).results[0].result_id==="result:book.spread");assert(!nodes["analysis-archive-delete"].disabled)});
 test("details lazy and result card",()=>{assert(nodes["analysis-results"].children.length===0);assert(nodes["analysis-cards"].children[0].className==="indicator-card");nodes["analysis-result-details"].open=true;nodes["analysis-result-details"].ontoggle();assert(nodes["analysis-results"].children.length>0)});
 await nodes["analysis-archive-delete"].onclick();
 test("archive delete",()=>assert(stored===null&&nodes["analysis-archive-download"].disabled));

 test("invalidation",()=>{ctl.reset();assert(nodes.analysis.hidden&&nodes["analysis-download"].disabled)});
 test("board cancel",()=>{ctl.setPacket(sample);nodes["analysis-observation"].value="book1";nodes["analysis-observation"].onchange();assert(nodes["analysis-trades"].hidden&&!nodes["analysis-book"].hidden);nodes["analysis-run"].onclick();assert(posted.settings.observation_id==="book1");const w=active;nodes["analysis-cancel"].onclick();assert(w.terminated&&nodes["analysis-download"].disabled)});
 test("cutoff",()=>assert(api.displayEnd([{elapsed:"ended"},{elapsed:"ongoing"},{elapsed:"future"}])===2));
 test("approximate label",()=>assert(api.display({kind:"approximate",number:.2}).startsWith("≈")));
 test("invalid session",()=>{let bad=false;try{api.parseSegments("2026-12-09,2026-12-10")}catch{bad=true}assert(bad)});

 const csv=JSON.parse(JSON.stringify(sample));csv.dataset_kind="observed";csv.analysis_as_of=null;csv.observations=csv.observations.filter(o=>o.kind==="trades");csv.sources.forEach(s=>{s.kind="csv"});
 csv.observations[0].available_at=null;csv.observations[0].data.coverage="unknown";
 const o=csv.observations[0];o.data.trades.push({...o.data.trades[0],trade_time:"2026-12-08T09:00:01+09:00"});
 test("quick workflow by default",()=>{ctl.setPacket(csv);assert(nodes["analysis-workflow"].value==="quick"&&!nodes["analysis-workflow"].disabled);assert(nodes["analysis-manual"].hidden&&!nodes["analysis-advanced"].open);assert(nodes["analysis-day"].value==="2026-12-09");assert(nodes["analysis-quick-note"].textContent.includes("未確認"))});
 test("quick run without confirmation",()=>{assert(!nodes["analysis-confirm"].checked);nodes["analysis-run"].onclick();assert(posted.theory.enabled===true&&posted.theory.options_text==="");assert(posted.settings.workflow==="quick",nodes["analysis-status"].textContent);assert(posted.settings.mode==="exploratory"&&posted.settings.series_scope==="observed_rows"&&posted.settings.coverage_ranges.length===0);assert(posted.settings.time_basis.includes("assumption")&&posted.settings.segments.every(s=>s.basis.includes("unverified")));assert(o.available_at===null&&csv.analysis_as_of===null)});
 test("date choice changes time range and cutoff",()=>{nodes["analysis-day"].value="2026-12-08";nodes["analysis-day"].onchange();nodes["analysis-run"].onclick();assert(posted.settings.analysis_as_of==="2026-12-08T00:00:02Z");assert(posted.settings.segments.every(s=>s.start.startsWith("2026-12-08")))});
 test("manual mode retains original confirmation",()=>{nodes["analysis-workflow"].value="manual";nodes["analysis-workflow"].onchange();assert(nodes["analysis-advanced"].open&&!nodes["analysis-manual"].hidden);nodes["analysis-run"].onclick();assert(nodes["analysis-status"].textContent.includes("確認"))});
 test("uncertain time excludes quick mode",()=>{const q=JSON.parse(JSON.stringify(csv));q.observations[0].data.trades[0].trade_time=null;ctl.setPacket(q);assert(nodes["analysis-workflow"].value==="manual"&&nodes["analysis-workflow"].disabled)});
 test("quick settings reject invalid date",()=>{let bad=false;try{api.quickSettings(csv,o,"2020-01-01",60)}catch{bad=true}assert(bad)});

 const rational={decimal:"123.456789123",numerator:"123456789123",denominator:"1000000000"};
 const p1={start:"2026-12-09T09:00:00+09:00",end:"2026-12-09T09:01:00+09:00",elapsed:"ended",quality:"defined",value:rational,value_scope:"observed_rows",unit:"JPY/share",reasons:["UNKNOWN_COVERAGE"]};
 const p2={...p1,start:"2026-12-09T09:01:00+09:00",end:"2026-12-09T09:02:00+09:00",quality:"undefined",value:null,reasons:["ORDER_AMBIGUOUS","UNKNOWN_COVERAGE"]};
 const p3={...p1,elapsed:"future",value:{decimal:"999"}};
 const r={result_id:"result:ma.sma",feature_id:"ma.sma",quality:"defined",unit:"JPY/share",value_scope:"other",reasons:["EXPLORATORY_ONLY"],value:{kind:"scalar_series",points:[p1,p2,p3]}};
 test("last defined is explicitly historical",()=>{const x=api.summaryRecord(r);assert(x.stale&&x.latest===p1&&x.tail===p2&&x.value===rational&&x.reasons.includes("同一秒内の約定順序が不明"))});
 test("future values never used",()=>{const x=api.summaryRecord({...r,value:{kind:"scalar_series",points:[p2,p3]}});assert(x.value===null&&!x.stale)});
 test("current value is not stale",()=>{const x=api.summaryRecord({...r,value:{kind:"scalar_series",points:[p1]}});assert(!x.stale&&x.value===rational)});
 test("display rounding does not mutate result",()=>{const before=JSON.stringify(rational);assert(api.summaryValue(rational,"JPY/share")==="123.45679 円");assert(JSON.stringify(rational)===before)});
 test("full export retains exact values and warnings",()=>{const b=api.resultBundle({settings:{mode:"exploratory"},requests:["ma.sma"],results:[r],warnings:[{message:"fixture"}],input_packet_ref:"synthetic:ref"});assert(b.results[0].value.points[0].value.numerator==="123456789123"&&b.warnings.length===1&&b.results[0].value.points.length===3)});
 test("unavailable scalar remains unavailable",()=>assert(api.summaryRecord({...r,quality:"undefined",value:null}).value===null));
 test("theory settings cannot change context",()=>{let bad=false;try{theoryOptions("trades",'{"analysis_as_of":"future"}')}catch{bad=true}assert(bad)});
 test("theory settings are explicit and optional",()=>{assert(theoryOptions("trades","").statistics_train_count===undefined);assert(theoryOptions("trades",'{"statistics_window":60}').statistics_window===60);let bad=false;try{theoryOptions("order_book",'{"bayes_alpha":"1"}')}catch{bad=true}assert(bad)});
 test("theory runs on quick by default",()=>{ctl.setPacket(csv);nodes["analysis-run"].onclick();assert(posted.theory.enabled===true)});
 test("theory can be disabled",()=>{nodes["analysis-theory-enabled"].checked=false;nodes["analysis-run"].onclick();assert(posted.theory.enabled===false);nodes["analysis-theory-enabled"].checked=true});
 const dummy={ok:true,runs:[{run_id:"selected",run:{settings:{observation_id:o.id},results:[{knowledge_id:"T-0040",instrument_id:o.instrument_id,applicability:"candidate",settings:{target_end:"2026-12-09T09:01:00+09:00"},conclusions:[{output_id:"rsi",quality:"defined",value:{decimal:"65"},unit:"percent",scope:"observed_rows",claim_kind:"descriptive"}],checks:[]},{knowledge_id:"T-0009",applicability:"undetermined",checks:[{state:"unknown",reason:"VERIFIED_MODEL_CONTEXT_REQUIRED"}]}]}}],report:{identities:[],model_comparisons:[],shared_evidence:{shared_observations:[],shared_sources:[]}}};
 const base={ok:true,results:[],settings:{mode:"exploratory"},requests:[],input_packet_ref:"synthetic:test"};
 test("compact theory display and saved evidence",()=>{nodes["analysis-run"].onclick();active.onmessage({data:{...base,theory_integration:dummy}});assert(!nodes["analysis-theory-output"].hidden&&nodes["analysis-theory-cards"].children.length===1&&nodes["analysis-theory-held"].children.length===1,nodes["analysis-status"].textContent);nodes["analysis-download"].onclick();assert(JSON.parse(saved.text).theory_integration.runs[0].run.results.length===2)});
 await nodes["analysis-archive-download"].onclick();
 test("archive retains theory",()=>assert(stored.bundle.theory_integration.runs.length===1));
 test("identity violation hides candidate cards",()=>{const x=JSON.parse(JSON.stringify(dummy));x.report.identities=[{checks:[{state:"fail"}]}];nodes["analysis-run"].onclick();active.onmessage({data:{...base,theory_integration:x}});assert(nodes["analysis-theory-note"].textContent.includes("不一致"));assert(nodes["analysis-theory-cards"].children[0].tag==="p")});
 test("theory failure preserves indicator export",()=>{nodes["analysis-run"].onclick();active.onmessage({data:{...base,theory_integration:{ok:false,errors:[{message:"fixture error"}]}}});assert(!nodes["analysis-download"].disabled&&nodes["analysis-status"].textContent.includes("理論分析はエラー"));nodes["analysis-download"].onclick();assert(JSON.parse(saved.text).theory_integration.ok===false)});
 test("disabled theory panel hidden",()=>{nodes["analysis-run"].onclick();active.onmessage({data:base});assert(nodes["analysis-theory-output"].hidden)});
 const share={kind:"strategy_analysis_input",strategy_analysis_version:"0.1",dataset_kind:"synthetic"};
 test("current share export",()=>{nodes["analysis-run"].onclick();active.onmessage({data:{...base,strategy_export:share}});assert(!nodes["analysis-share"].disabled);nodes["analysis-share"].onclick();assert(saved.name==="invest-strategy-analysis.json"&&JSON.parse(saved.text).kind==="strategy_analysis_input")});
 await nodes["analysis-archive-share"].onclick();
 test("archive share export",()=>{assert(stored.bundle.strategy_export.kind==="strategy_analysis_input"&&saved.name==="invest-strategy-analysis.json")});
 test("reset prevents stale share",()=>{ctl.reset();assert(nodes["analysis-share"].disabled)});
 test("share failure retains detailed export",()=>{ctl.setPacket(csv);nodes["analysis-run"].onclick();active.onmessage({data:{...base,strategy_export_error:"fixture"}});assert(nodes["analysis-share"].disabled&&!nodes["analysis-download"].disabled&&nodes["analysis-share-state"].textContent.includes("失敗"))});
 test("multi context checked for trade",()=>{ctl.setPacket(csv);nodes["analysis-run"].onclick();assert(posted.multi_context===true)});
 test("single context selectable",()=>{nodes["analysis-multi"].checked=false;nodes["analysis-run"].onclick();assert(posted.multi_context===false)});
 test("worker progress keeps run active",()=>{nodes["analysis-run"].onclick();active.onmessage({data:{progress:{completed:0,total:2,context_id:"trades-300"}}});assert(!active.terminated&&nodes["analysis-status"].textContent.includes("追加分析中"))});
 test("multi result detailed archive projection",()=>{active.onmessage({data:{...base,strategy_export:{...share,strategy_analysis_version:"0.2"},additional_contexts:[{context_id:"trades-300",state:"computed",result:{ok:true,strategy_export:share}}]}});nodes["analysis-download"].onclick();assert(JSON.parse(saved.text).additional_contexts.length===1);nodes["analysis-share"].onclick();assert(JSON.parse(saved.text).strategy_analysis_version==="0.2")});
 return n;
}
console.log("OK "+await smoke(read("analysis-ui.mjs"),registry,JSON.parse(read("analysis-sample.json")),read("index.html"),read("app.mjs"),assert.ok,theoryOptions,theorySummary)+" mock UI tests");
