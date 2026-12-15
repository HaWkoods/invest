// T-0038, A-0003, A-0004. Generated in-memory data only.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createHash,webcrypto} from 'node:crypto';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const read=path=>readFileSync(new URL('../docs/'+path, import.meta.url),'utf8');
const html=read('replay/index.html'),js=read('replay/replay.js');
for(const type of ['js','css']){
 const file='replay.'+type;
 assert(html.includes('./'+file+'?v='+createHash('sha256').update(read('replay/'+file)).digest('hex').slice(0,12)));
}
assert(html.includes("connect-src 'none'")&&html.includes("form-action 'none'"));
assert(!/localStorage|sessionStorage|indexedDB|XMLHttpRequest|fetch\s*\(|sendBeacon|innerHTML/.test(js));
for (const page of ['index.html','desk/index.html','desk/review.html','app/index.html'])assert(read(page).includes('replay/'));
class Element{
 constructor(tag){this.options=Array.from({length:5},()=>({}));this.tag=tag;this.children=[];this.value='';this.hidden=false;this._text=''}
 set textContent(x){this._text=String(x);this.children=[]}
 get textContent(){return this._text+this.children.map(e=>e.textContent).join(' ')}
 append(...x){this.children.push(...x)}
 replaceChildren(...x){this.children=x;this._text=''}
 setAttribute(k,v){this[k]=v}
 insertBefore(x){this.children.push(x)}
 select(){}
 click(){this.onclick?.()}
 scrollIntoView(){}
}
const els={},dom={getElementById:id=>{assert(els[id],id);return els[id]},createElement:t=>new Element(t)};
for(const [,tag,id,attrs] of html.matchAll(/<(\w+) [^>]*?id="([^"]+)"([^>]*)>/g)){
 assert(!els[id]);const el=els[id]=new Element(tag);el.hidden=attrs.includes('hidden');el.checked=attrs.includes('checked');el.value=attrs.match(/value="([^"]+)"/)?.[1]||''
}
els.group.value='0';els.mode.value='observed';
const api=new Function('document',js+';return {audit,scan,readGrouping,rank:()=>rankReport,scoreStocks,calendarInfo,minimumCalendar,rankPenalty,stampRecords,priceBand}')(dom);
const file=(name,bytes)=>({name,arrayBuffer:async()=>bytes});
const {scan,audit}=api;
const head='日付,時間 ,約定値,出来高\n';
const dates=Array.from({length:150},(_,i)=>new Date(Date.UTC(2025,0,i+1)).toISOString().slice(0,10));
function sample(days,fn=()=>({}),offset=0){
 return head+dates.slice(offset,days+offset).map((date,j)=>{
   const i=j+offset;
   const {exit=112+i%2,absent=false,skip=false,noBuy=false,late=false,flat=false,tail=115,missing=false}=fn(i);
   if(absent)return '';
   const lines=[['09:00:00',100],['09:10:00',skip?100:101],['09:12:00',skip?100:102],['09:13:01',skip?100:103],['09:14:12',skip?100:104]];
   if(!noBuy)lines.push([late?'09:16:01':'09:15:01',105]);
   if(!missing)lines.push([late?'09:31:01':'09:30:01',flat?112:exit]);
   lines.push(['15:30:00',tail]);
   return lines.map(([h,p])=>[date,h,p,100].join(',')).join('\n')
 }).filter(x=>x).join('\n')
}
const source=(code,s)=>({code,...scan(s)});
function make(arr,through='',cost=100){
 const raws=arr.map(([code,s])=>source(code,s));
 const data=raws.map(f=>[f.code,audit([f])]);
 return api.scoreStocks(data,api.calendarInfo(raws,through),cost)
}
const filter=(fn,days=80,cost=100)=>make([['1001',sample(days,fn)]],'',cost).rows[0];
assert.equal(api.minimumCalendar(20),79);assert.equal(api.minimumCalendar(3),11);
const good=filter();assert.equal(good.state,'rank');assert.equal(good.rank,1);
assert.equal(good.stage[1].p.avg,650);assert(Math.abs(good.stage[1].p.se-50/Math.sqrt(19))<1e-10);
assert.equal(good.points,Math.round(10*(650-api.rankPenalty(1)*50/Math.sqrt(19)))/10);
assert.equal(filter(undefined,78).rank,null);assert.equal(filter(undefined,79).rank,1);
assert.equal(filter(()=>({flat:true})).status,'誤差不明');
assert.equal(filter(i=>({missing:i===45})).missingExit,1);
assert.equal(filter(i=>({noBuy:i===68})).missingBuy,1);
assert.equal(filter(i=>({skip:i===72})).status,'件数不足');
assert.equal(filter(i=>i>=60?{exit:100+i%2}:{}).state,'skip');
assert.equal(filter(i=>i>=60?{exit:225+i%2}:{}).points,good.points);
assert.equal(filter(i=>i>=40&&i<60?{exit:100+i%2}:{}).status,'見送り');
assert.equal(filter(()=>({late:true})).x.pick.arm.id,'wait');
assert.equal(filter(undefined,80,1000).state,'none');
assert.equal(filter(i=>({exit:1100+i%2,tail:90})).price,'low');
assert.equal(filter(i=>i>=60&&i<65?{exit:105.95}:{exit:200+i%2},120).state,'skip');
const same=make([['1002',sample(80)],['1001',sample(80)],['1003',sample(80,i=>({exit:111+i%2}))]]);
assert.deepEqual(same.ranked.map(x=>[x.code,x.rank]),[['1001',1],['1002',1],['1003',3]]);
const hole=make([['1001',sample(100)],['1002',sample(100,i=>({absent:i===56}))]]);
assert.equal(hole.rows[1].status,'収録を確認');
const locked=make([['1001',sample(100,i=>i>=80?{exit:2}:{} )],['1500',sample(20,undefined,80)]],dates[79]);
assert.equal(locked.rows.length,1);assert.equal(locked.rows[0].points,good.points);assert.equal(locked.rows[0].after.n,20);assert(locked.rows[0].after.net<0);
assert.deepEqual(locked.rows[0].x,good.x);
const tier=(n,k,end,lost=false)=>sample(25,i=>({skip:i<12?i>=n:i<18?i>=12+k:i>=18+end,missing:lost&&i===18,exit:i<12?111:i<18?100:115}));
const small=make([['1001',tier(5,2,2,true)],['1002',tier(6,2,5)],['1003',tier(7,3,6)],['1004',sample(25,()=>({skip:true}))]]);
assert.equal(small.ranked.length,0);assert.equal(small.wait.length,3);
assert.deepEqual(small.wait.map(r=>r.code),['1003','1002','1001']);
assert.equal(small.wait[2].stage[2].p.net,null);
const cross=sample(2)+'\n'+dates[1]+',15:30:00,1001,100';
assert.equal(api.priceBand(audit([scan(cross)])),'unknown');
const sealed=s=>api.stampRecords(scan(s,null,true));
{
 const a=await sealed(sample(5)),b=await sealed(sample(5,undefined,3));
 assert(a.days.every(r=>r.proof?.length===64&&!r.sourceRows));
 const combined=audit([a,b],true);assert.equal(combined.length,8);assert.equal(combined.filter(r=>r.same).length,2);
 assert.equal(combined.filter(r=>r.reason).length,0);assert.equal(audit([a,b]).filter(r=>r.reason==='multi').length,2);
 const mod=await sealed(sample(5,i=>i===3?{exit:10}:{},3));
 assert.equal(audit([a,mod],true).filter(r=>r.reason==='multi').length,1);
 const rlines=sample(1).split('\n');
 const normal=await sealed(sample(1)),reversed=await sealed(head+rlines.slice(1).reverse().join('\n'));
 const repeated=await sealed(sample(1)+'\n'+rlines[3]);
 assert.equal(audit([normal,reversed],true)[0].reason,'multi');
 assert.equal(audit([normal,repeated],true)[0].reason,'multi');
 assert.equal(audit([normal,{...reversed,n:400000}],true)[0].cut,true);
 assert.equal(audit([normal,{...reversed,n:400000}],true)[0].reason,'');
 assert.equal(audit([normal,scan(sample(1))],true)[0].reason,'multi');
 assert.equal(audit([normal,{...normal,bad:1}],true)[0].reason,'multi');
 const input=(code,s,id='')=>file('TickChart('+code+')'+id+'.csv',Buffer.from(s));
 els.folder.files=[input('1001',sample(25)),input('1002',sample(25,i=>({exit:111+i%2,tail:50})))];
 await els.folder.onchange();els.run.onclick();
 assert(!els.ranks.hidden&&els.review.hidden&&els.historyPanel.hidden&&!els.rankBody.hidden);
 assert(els.rankTitle.textContent.includes('保留'));assert(els.rankCalendar.textContent.includes('あと最低54日'));
 assert(els.queue.textContent.includes('12 / 6 / 7回'));
 const first=els.queue.children[0].children[1].children[0];
 first.open=true;first.ontoggle();assert(first.textContent.includes('評価額'));
 els.through.value=dates[24];els.through.onchange();
 els.pick.files=[input('1001',sample(60,undefined,20),'extra'),input('1002',sample(60,i=>({exit:111+i%2,tail:50}),20),'extra')];
 await els.pick.onchange();els.run.onclick();
 assert.equal(els.through.value,dates[24]);assert(els.queue.textContent.includes('55回完了'));
 assert(els.overlapNote.textContent.includes('1回使用 10日'));assert.equal(api.rank().board.wait.length,2);
 els.through.value='';els.through.onchange();assert.equal(api.rank().board.ranked.length,2);
 const score=api.rank().board.ranked[1].points;
 els.band.value='low';els.band.onchange();assert(els.rankList.textContent.includes('2位'));assert(!els.rankList.textContent.includes('1位'));
 els.filterCode.value='1002';els.filterCode.oninput();assert.equal(api.rank().board.ranked[1].points,score);
 els.choiceTab.onclick();assert(els.ranks.hidden&&!els.review.hidden&&!els.dateField.hidden);
 els.allTab.onclick();assert(els.ranks.hidden&&!els.historyPanel.hidden&&els.dateField.hidden);
 els.rankTab.onclick();assert(!els.ranks.hidden&&els.historyPanel.hidden);
 els.cost.value='-1';els.cost.oninput();assert(els.rankBody.hidden&&!api.rank());
 els.reset.onclick();assert(els.results.hidden&&els.rankBody.hidden&&!els.through.value&&els.band.value==='all');
 els.cost.value='100';
 assert(els.groupField.hidden);
 assert.throws(()=>api.readGrouping('第一優先\t1Z0A\tA\n追加\t1Z0A\tB'));
 assert.throws(()=>api.readGrouping('不正\t1Z0A'));
 const groupFile=file('Invest-Replay-Groups.txt',Buffer.from('\uFEFF# list\r\n第一優先\t1Z0A\t架空テストA\r\n追加\t1Z1A\t架空テストB\r\n'));
 els.pick.files=[groupFile,input('1Z0A',sample(25)),input('1Z1A',sample(25))];
 await els.pick.onchange();els.run.onclick();
 assert(!els.groupField.hidden&&els.example.disabled&&els.groupStatus.textContent.includes('2件'));
 els.group.value='1';els.group.onchange();
 assert(els.queue.textContent.includes('架空テストA')&&!els.queue.textContent.includes('架空テストB'));
 els.group.value='3';els.group.onchange();
 assert(!els.queue.textContent.includes('架空テストA')&&els.queue.textContent.includes('架空テストB'));
 els.reset.onclick();assert(els.groupField.hidden&&!els.groupStatus.textContent&&!els.example.disabled);
 els.example.click();
 assert(!els.sampleNotice.hidden&&els.dir.disabled&&els.choose.disabled&&!els.results.hidden);
 assert.equal(api.rank().board.ranked.length,2);
 assert(els.diagnosis.value.startsWith('架空データ'));
 els.reset.onclick();assert(els.sampleNotice.hidden&&!els.dir.disabled&&!els.choose.disabled&&els.results.hidden);
 console.log('PASS 0.5 — minimum 79 days, ranking, ties, vetoes, held-out period, filters, queued research, overlap proofs, reset, controls and details')
}
