import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../docs/app/"+p,import.meta.url),"utf8");
function testOptionalChart(source,html,assert){
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]);
 let svgCalls=0;
 class Node{constructor(tag){this.tag=tag;this.children=[];this.style={};this.open=false;this.hidden=false;this.textContent=""}append(...xs){this.children.push(...xs)}replaceChildren(...xs){this.children=[...xs]}setAttribute(k,v){this[k]=v}}
 const nodes=Object.fromEntries(ids.map(id=>[id,new Node("div")]));
 const document={getElementById:id=>nodes[id],createElement:tag=>new Node(tag),createElementNS:(ns,tag)=>{svgCalls++;return new Node(tag)}};
 const render=new Function("registry","document",source.replace(/^import[^\n]*\n/gm,"").replace(/export \{[^}]+\};/,"return render;").replaceAll("import.meta.url",'"https://example.test/"'))([],document);
 const p={start:"2026-12-09T09:00:00+09:00",end:"2026-12-09T09:01:00+09:00",elapsed:"ended",segment_index:0,coverage:"unknown",observed_row_count:1,fields:Object.fromEntries(["open","high","low","close","volume"].map(k=>[k,{value:"100",reasons:[]}])),reasons:[]};
 const r={feature_id:"ma.sma",result_id:"result:ma.sma",quality:"defined",unit:"JPY/share",reasons:[],value:{kind:"scalar_series",points:[{...p,quality:"defined",value:{decimal:"100"},unit:"JPY/share",reasons:[]}]}};
 const run={results:[{feature_id:"bar.ohlcv",value:{aggregation:{bars:[p]}}},r],requests:["ma.sma"],settings:{mode:"exploratory",series_scope:"observed_rows"}};
 render(run);
 const d=nodes["analysis-chart-details"],c=nodes["analysis-chart"];
 assert(!d.hidden&&!d.open&&c.children.length===0&&svgCalls===0,"default no chart");
 assert(nodes["analysis-cards"].children.length===1,"indicator visible");
 d.ontoggle();assert(svgCalls===0,"closed toggle no drawing");
 d.open=true;d.ontoggle();assert(svgCalls>0&&c.children.length>0,"optional drawing");
 const calls=svgCalls;d.ontoggle();assert(svgCalls===calls,"no redundant drawing");
 render({...run,results:[r]});assert(d.hidden&&!d.open&&c.children.length===0,"reset and board/no chart");
 assert(nodes["analysis-cards"].children.length===1,"numeric result kept");
 return 7;
}
console.log("OK "+testOptionalChart(read("analysis-ui.mjs"),read("index.html"),assert.ok)+" tests");
