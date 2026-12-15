'use strict';
// CSV is an observation source, not a quote or derived series.
function parseCSV(text){
 if(typeof text!=="string")throw Error("CSV text required");
 text=text.replace(/^\uFEFF/,"");
 const separator=text.split(/\r|\n/,12).some(s=>s.split('\t').length>=4)?'\t':',';const rows=[];let row=[],v="",quoted=false,closed=false;
 const push=()=>{row.push(v);v="";closed=false};
 const line=()=>{push();rows.push(row);row=[]};
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(quoted){if(c==='"'){if(text[i+1]==='"'){v+='"';i++}else{quoted=false;closed=true}}else v+=c;continue}
  if(c===separator){push();continue}
  if(c==="\r"||c==="\n"){if(c==="\r"&&text[i+1]==="\n")i++;line();continue}
  if(closed)throw Error("Unexpected text after closing quote at record "+(rows.length+1));
  if(c==='"'){if(v!=="")throw Error("Unexpected quote");quoted=true}else v+=c;
 }
 if(quoted)throw Error("Unclosed CSV quote");
 if(row.length||v!==""||closed)line();
 if(rows.length<2)throw Error("CSV has no data rows");
 return rows;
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

// Optional label list. These names and lists live in this tab only.
const focus=[], extra=[], groups=[focus,extra,[],[]], codes=[], names=new Map();
const isExtra=code=>groups[3].includes(code);
const groupName='Invest-Replay-Groups.txt';
const labels=['第一優先','第二優先','比較用','追加'];
function readGrouping(source){
 const parsed=[],seen=new Set();
 for(const [i,line] of source.replace(/^\uFEFF/,'').split(/\r\n|\n|\r/).entries()){
   if(!line.trim()||line.trim().startsWith('#'))continue;
   const row=line.split('\t').map(s=>s.trim());
   const idx=labels.indexOf(row[0]),code=(row[1]||'').normalize('NFKC').toUpperCase();
   if(idx<0||row.length<2||row.length>3||!/^[0-9][0-9A-Z][0-9][0-9A-Z]$/.test(code)||
      seen.has(code)||row[2]?.length>80||parsed.length>=2000)
     throw Error((i+1)+'行目の区分、コード、重複または件数を確認してください');
   seen.add(code);parsed.push({idx,code,name:row[2]||''})
 }
 if(!parsed.length)throw Error('銘柄グループに記録がありません');
 return parsed
}
function setGroups(rows=[]){
 groups.forEach(g=>g.length=0);codes.length=0;names.clear();
 for(const r of rows){groups[r.idx].push(r.code);codes.push(r.code);names.set(r.code,r.name)}
 $('group').value='0';
 $('groupStatus').textContent=rows.length?'銘柄グループ '+rows.length+'件を読み込みました。':'';
}
function updateGroups(){
 const has=codes.length>0;
 $('groupField').hidden=!has;
 for(let i=1;i<=3;i++)buttons[i].hidden=!groups[i-1].length;
 $('group').options[1].textContent='優先銘柄（'+(focus.length+extra.length)+'）';
 $('group').options[3].textContent='追加銘柄（'+groups[3].length+'）';
 $('group').options[1].disabled=!(focus.length+extra.length);
 $('group').options[3].disabled=!groups[3].length;
 $('group').options[4].disabled=!(focus.length+extra.length+groups[3].length);
}

function identify(name){
 const hits=[...name.normalize("NFKC").toUpperCase().matchAll(/(?:^|[^0-9A-Z])([0-9][A-Z0-9][0-9][0-9A-Z])(?=$|[^0-9A-Z])/g)].map(m=>m[1]);
 const ticker=name.normalize('NFKC').toUpperCase().match(/(?:TICKCHART|TIMECHART|DAYCHART|DAILYCHART|CHART)\(([0-9][A-Z0-9][0-9][0-9A-Z])\)/);
 return ticker?.[1]??(hits.length===1?hits[0]:'');
}
function norm(s){
 return s.normalize('NFKC').trim().toLowerCase().replace(/[\s\u200b\ufeff]/g,'').replace(/(?:\((?:円|株|千株|百株|株数|単位:株)\)|\[(?:円|株|千株)\])$/,'');
}
function stampDay(s){
 const value=s.normalize('NFKC').trim().replace(/\s*\([月火水木金土日](?:曜日)?\)$/,'').replace(/^(\d{4})(\d{2})(\d{2})$/,'$1/$2/$3').replace(/[年月.]/g,'/').replace(/日$/,'');
 return date(value);
}
const required=['日付','始値','高値','安値','終値','出来高'];
const lookup=[['日付','年月日','日付年月日','日付(曜日)','取引日','日','日付け','日時','date','datetime'],['始値','始','始め値','open'],['高値','高','high'],['安値','安','low'],['終値','終','終り値','終わり値','close'],['出来高','売買高','出来高株数','volume','約定数量'],['時間','時刻','time'],['約定値','約定価格','price']];
function fields(row){
 const h=row.map(norm);
 return lookup.map(keys=>{
   const indices=h.flatMap((s,i)=>keys.includes(s)?[i]:[]);
   return indices.length===1?indices[0]:indices.length?-2:-1;
 });
}
function scan(text,manual,proof=false){
 const rows=parseCSV(text);
 let best=-1,offset=0,colsFound;
 for(let j=0;j<Math.min(24,rows.length);j++){
   const ids=fields(rows[j]),score=ids.filter(k=>k>=0).length;
   if(score>best){best=score;offset=j;colsFound=ids}
   if(score>=4&&ids[0]>=0&&ids[5]>=0&&((ids[6]>=0&&ids[7]>=0)||ids.slice(1,5).every(k=>k>=0)))break;
 }
 const header=rows[offset],key=JSON.stringify(header.map(norm));
 let [d,o,h,l,c,v,t,p]=colsFound;
 if(manual){
   if(manual.key!==key)throw Error('列名が変わりました。ファイルを選び直してください');
   [d,o,h,l,c,v]=manual.indices;
 }
 const ohlc=[o,h,l,c],tick=!manual&&p>=0&&t>=0&&d>=0&&v>=0;
 if(!tick&&header.some(s=>/週足|月足|\d+週移動平均|\d+週平均|月中平均|分足/.test(norm(s))))throw Error('日足以外の見出しがあります。足種を確認してください');
 if(!tick&&(d<0||v<0||ohlc.some(k=>k<0))){
   const missing=required.filter((_,i)=>colsFound[i]<0);
   const err=Error('列を特定できません　'+missing.join('・'));
   if(!manual&&header.length>=6&&offset+1<rows.length&&!(t>=0&&p>=0)){
     err.schema={header,key,indices:colsFound.slice(0,6)};
   }
   throw err;
 }
 if(!tick&&t>=0&&rows.slice(offset+1).some(r=>!['','-','--','―'].includes((r[t]||'').trim())))throw Error('時刻の入った四本値です。分足かどうか確認してください');
 if(tick&&ohlc.every(x=>x>=0))throw Error('約定値と四本値の両方があり、種類を特定できません');
 const start=offset+1;
 if(start>=rows.length)throw Error('見出しの後にデータがありません');
 const dates=new Map(),issues=[],cols=tick?[p]:ohlc;
 const coarse=/(?:千株|百株)/.test(header[v].normalize('NFKC'));
 if(coarse)issues.push('数量が百株・千株単位のため照合対象外');
 let unknownBad=0;
 let last='',sign=0,reverse=0,repeat=0,bad=0,old='',day='';
 for(let i=start;i<rows.length;i++){
   const row=rows[i];let observedRange;
   try{
     if(row.length!==header.length&&(tick||row.length<=Math.max(d,v,...cols)||row.slice(header.length).some(x=>x.trim())||header.slice(row.length).some(x=>x.trim())))throw Error('列数');
     if(row[d]!==old||!day){day=stampDay(row[d]);old=row[d]}
     let stamp='';
     if(tick){
       if(!/^\d{1,2}:\d\d:\d\d$/.test(row[t].trim()))throw Error('時刻の秒を確認');
       stamp=clock(row[t]);
     }
     const key=day+stamp;
     const dir=key===last?0:key>last?1:-1;
     if(last&&dir){if(sign&&dir!==sign)reverse++;sign=dir}
     last=key;
     const range=dates.get(day)??{day,lo:stamp,hi:stamp,n:0};
     if(!tick&&range.n)repeat++;
     range.n++; if(stamp<range.lo)range.lo=stamp;if(stamp>range.hi)range.hi=stamp;
     dates.set(day,range);observedRange=range;
     const quantity=dec(row[v],true);
     if(quantity===null)throw Error('数量に空欄');
     range.qty=(range.qty||0)+quantity;
     if(!Number.isSafeInteger(range.qty))throw Error('数量の範囲');
     if(tick){
       const price=Number(dec(row[p]));
       observe(range,stamp,price,quantity);
       if(proof)(range.sourceRows??=rows.slice(0,start)).push(row);
       if(!range.tail||stamp>range.tail.stamp)range.tail={stamp,low:price,high:price};
       else if(stamp===range.tail.stamp){
         range.tail.low=Math.min(range.tail.low,price);range.tail.high=Math.max(range.tail.high,price)
       }
     }
     else if(cols.some(k=>dec(row[k])===null))throw Error('価格に空欄');
   }catch(e){if(observedRange)observedRange.invalid=true;else unknownBad++;bad++;if(issues.length<3)issues.push((i+1)+'行目 '+e.message.split(':')[0])}
 }
 if(!dates.size)throw Error('収録日を読み取れません　'+(issues[0]||''));
 if(offset)issues.push('見出しは'+(offset+1)+'行目');
 if(manual)issues.push('列を手動設定');
 const days=[...dates.values()].sort((a,b)=>a.day.localeCompare(b.day));
 if(bad)issues.unshift('要確認 '+bad+'行');
 if(reverse)issues.push('掲載順が途中で変化');
 if(repeat)issues.push('日足で日付が重複');
 if(tick&&days[0].lo>'09:00:00')issues.push('最古日 '+days[0].lo+' から（欠測未確定）');
 if(tick&&days.at(-1).hi<'15:30:00')issues.push('最新日 '+days.at(-1).hi+' まで');
 if(tick&&rows.length-start===400000)issues.push('40万行・切れ目を確認');
 return {tick,days,n:rows.length-start,issues,bad,reverse,repeat,unknownBad,coarse};
}
function summarize(files,code){
 const entries=files.filter(x=>x.code===code&&!x.error),ticks=new Map(),daily=new Set(),overlap=new Set(),dual=new Set(),issues=[];
 for(const f of entries){
   const ds=f.days;
   for(const x of ds){
     if(!f.tick){if(daily.has(x.day))dual.add(x.day);daily.add(x.day);continue}
     const ranges=ticks.get(x.day)??[];
     if(ranges.some(y=>x.lo<=y.hi&&x.hi>=y.lo))overlap.add(x.day);
     ranges.push(x);ticks.set(x.day,ranges);
   }
   if(f.bad||f.reverse||f.repeat||f.coarse)issues.push("行・単位の確認");
   if(f.tick&&f.n===400000)issues.push("40万行");
 }
 const sorted=[...ticks.keys()].sort(),bars=[...daily].sort();
 if(overlap.size)issues.push("歩み値重複候補 "+overlap.size+"日");
 if(dual.size)issues.push("日足重複 "+dual.size+"日");
 if(!sorted.length)issues.push("歩み値なし");
 if(!bars.length)issues.push("日足なし");
 if(sorted.length&&ticks.get(sorted[0]).every(x=>x.lo>'09:00:00'))issues.push("最古日の初約定が9時より後");
 if(sorted.length&&ticks.get(sorted.at(-1)).every(x=>x.hi<'15:30:00'))issues.push("最新日を確認");
 const gaps=bars.filter(x=>x>=sorted[0]&&x<=sorted.at(-1)&&!ticks.has(x));
 if(gaps.length)issues.push("日足のみ "+gaps.length+"日");
 return {entries,sorted,bars,gaps,overlap:[...overlap].sort(),issues:[...new Set(issues)]};
}

// Invest Replay 0.5 • T-0038. Aggregates are computed for fixed nonoverlapping
// intervals in each experiment. The trade order within a second is unknown.
const experimentsById={
 observed:{label:'1分 × 60秒',wide:false,wait:false},
 wide:{label:'3分 × 60秒',wide:true,wait:false},
 wait:{label:'1分 × 180秒',wide:false,wait:true},
 wideWait:{label:'3分 × 180秒',wide:true,wait:true},
 strict:{label:'0.1 旧条件',wide:false,wait:false}
};
const compareIds=['observed','wide','wait','wideWait'];
function vwapAdd(r,k,price,size){
 const a=r[k]??={cash:0,qty:0};
 a.cash+=price*size;a.qty+=size;
 if(!Number.isFinite(a.cash))throw Error('集計範囲');
}
function observe(r,t,price,size){
 if(!(price>0&&size>0&&Number.isFinite(price*size)))throw Error('価格・数量');
 if(t<'09:00:00'||t>'09:33:00')return;
 if(t<'09:15:00'){
   vwapAdd(r,t<'09:13:00'?'base':t<'09:14:00'?'m13':'m14',price,size);
   vwapAdd(r,t<'09:09:00'?'wBase':t<'09:12:00'?'wMid':'wEnd',price,size);
   return;
 }
 const k=t>='09:15:01'&&t<='09:18:00'?'buy':t>='09:30:01'&&t<='09:33:00'?'sell':'';
 if(!k)return;
 if(!r[k]||t<r[k].t)r[k]={t,price,size};
 else if(t===r[k].t){
   r[k].price=(k==='buy'?Math.max:Math.min)(r[k].price,price);
   r[k].size+=size;
 }
}
function simulate(r,block,id){
 const {wide,wait}=experimentsById[id];
 const res={signal:null,reason:block,entry:null,exit:null,bt:null,st:null};
 if(block)return res;
 const keys=wide?['wBase','wMid','wEnd']:['base','m13','m14'];
 const missing=keys.find(k=>!r[k]);
 if(missing){res.reason=missing;return res}
 const [a,b,c]=keys.map(k=>r[k].cash/r[k].qty);
 const gt=(x,y)=>x-y>1e-9;
 res.signal=gt(b,a)&&gt(c,b)?1:gt(a,b)&&gt(c,a)?2:0;
 // The first observed second must qualify. Never search ahead for a better price or size.
 const bought=r.buy&&r.buy.t<=(wait?'09:18:00':'09:16:00');
 const sold=r.sell&&r.sell.t<=(wait?'09:33:00':'09:31:00');
 if(!bought)res.reason='buy';
 else if(r.buy.size<100)res.reason='smallBuy';
 else{
   res.entry=r.buy.price;res.bt=r.buy.t;
   if(!sold)res.reason='sell';
   else if(r.sell.size<100)res.reason='smallSell';
   else{res.exit=r.sell.price;res.st=r.sell.t}
 }
 return res;
}
const titles=['条件なし','上昇継続','VWAP回復'];
const reasons={
 multi:'歩み値が複数ファイル',bad:'不正行を含む歩み値ファイル',unit:'歩み値の数量単位を確認',edge:'40万行の最古日',late:'最初の記録が9時より後',
 wBase:'9時00〜08分台の約定なし',wMid:'9時09〜11分台の約定なし',wEnd:'9時12〜14分台の約定なし',
 base:'9時13分より前の約定なし',m13:'9時13分台の約定なし',m14:'9時14分台の約定なし',
 buy:'買い時刻に約定なし',smallBuy:'買いの最初の秒が100株未満',
 sell:'売り時刻に約定なし',smallSell:'売りの最初の秒が100株未満'
};
const statuses=['一致','差あり','日足なし','日足重複','未照合'];
function tally(xs,key){
 const m=new Map();
 for(const r of xs){const name=r[key];if(name)m.set(name,(m.get(name)||0)+1)}
 return [...m].sort((a,b)=>b[1]-a[1]);
}
function countBy(rows,key,val){return rows.reduce((n,r)=>n+Number(r[key]===val),0)}
function audit(entries,combine=false){
 const map=new Map();
 for(const f of entries){
   if(f.error||!f.tick)continue;
   for(const r of f.days){
     if(!map.has(r.day))map.set(r.day,{tr:[],bars:[]});
     map.get(r.day).tr.push({r,f});
   }
 }
 for(const f of entries){
   if(f.error||f.tick)continue;
   for(const r of f.days)map.get(r.day)?.bars.push({r,f});
 }
 const rows=[];
 for(const [day,{tr:original,bars}] of map){
   const {tr,same=false,cut=false}=combine?sameDaySource(original,day):{tr:original};
   const {r,f}=tr[0],bar=bars[0]?.r;
   // Daily volume is for a separate consistency check. It is never an input to an entry or an exit.
   const out={day,same,cut,tail:tr.length===1?r.tail:null,volume:'未照合',first:tr.length===1?r.lo:null,signal:null,reason:'',oldReason:'',bt:null,st:null};
   rows.push(out);
   if(!bars.length)out.volume='日足なし';
   else if(bars.length>1||bar.n>1)out.volume='日足重複';
   else if(tr.length===1&&!f.bad&&!bar.invalid&&!bars[0].f.unknownBad&&bar.qty>0&&r.qty>0&&!f.coarse&&!bars[0].f.coarse){
     out.volume=bar.qty===r.qty?'一致':'差あり';
     out.delta=r.qty-bar.qty;
   }
   let block='';
   if(tr.length!==1)block='multi';
   else if(f.bad)block='bad';
   else if(f.coarse)block='unit';
   else if(f.n===400000&&day===f.days[0].day)block='edge';
   const trials=Object.fromEntries(compareIds.map(id=>[id,simulate(r,block,id)]));
   Object.assign(out,trials.observed,{trials});
   out.oldReason=!block&&r.lo>'09:00:00'?'late':out.reason;
 }
 return rows.sort((x,y)=>y.day.localeCompare(x.day));
}
function modeId(key){
 return key===true?'strict':Object.hasOwn(experimentsById,key)?key:'observed'
}
function selectMode(observations,key){
 const id=modeId(key);
 return observations.map(r=>{
   const trial=id==='strict'?r.trials.observed:r.trials[id];
   const why=id==='strict'?r.oldReason:trial.reason;
   const baseComplete=!r.reason;
   return {...r,...trial,why,assessable:trial.signal!==null&&why!=='late',
     extra:!why&&!baseComplete,lost:!!why&&baseComplete,baseComplete};
 });
}
function pnl(r,cost){return Math.round(((r.exit-r.entry)*100-cost)*100)/100}
function study(rows,rule,cost){
 const triggered=rows.filter(r=>r.assessable&&(rule===0||r.signal===rule));
 const entered=triggered.filter(r=>r.bt);
 const values=entered.filter(r=>!r.why).map(r=>pnl(r,cost)),n=values.length;
 const avg=n?values.reduce((a,b)=>a+b,0)/n:null;
 return {n,avg,wins:values.filter(x=>x>0).length,triggered:triggered.length,entered:entered.length,
   unresolved:entered.length-n,
   se:n>1?Math.sqrt(values.reduce((s,x)=>s+(x-avg)**2,0)/(n*(n-1))):null};
}
function metrics(code,observations,key,cost){
 const id=modeId(key),rows=selectMode(observations,id);
 const stats=titles.map((_,i)=>study(rows,i,cost));
 const old=countBy(observations,'oldReason',''),now=countBy(observations,'reason','');
 const vol=Object.fromEntries(statuses.map(s=>[s,countBy(rows,'volume',s)]));
 const gained=countBy(rows,'extra',true),lost=countBy(rows,'lost',true);
 const common=now-lost;
 const delayedBuy=rows.filter(r=>r.assessable&&r.bt&&r.bt>'09:16:00').length;
 const delayedSell=rows.filter(r=>!r.why&&r.st>'09:31:00').length;
 return {id,code,rows,stats,vol,old,now,valid:stats[0].n,why:tally(rows,'why'),assessed:stats[0].triggered,
    gained,lost,common,delayedBuy,delayedSell};
}
function coverageStats(items){
 const sum=fn=>items.reduce((s,x)=>s+fn(x),0);
 return {
   count:items.length,total:sum(x=>x.rows.length),old:sum(x=>x.old),base:sum(x=>x.now),
   assessed:sum(x=>x.assessed),entered:sum(x=>x.stats[0].entered),valid:sum(x=>x.valid),
   unresolved:sum(x=>x.stats[0].unresolved),
   gained:sum(x=>x.gained),lost:sum(x=>x.lost),common:sum(x=>x.common),
   up:sum(x=>x.stats[1].n),recovery:sum(x=>x.stats[2].n),
   upCalls:sum(x=>x.stats[1].triggered),recoveryCalls:sum(x=>x.stats[2].triggered),
   delayedBuy:sum(x=>x.delayedBuy),delayedSell:sum(x=>x.delayedSell),
   zeros:sum(x=>x.valid===0?1:0),match:sum(x=>x.vol['一致']),diff:sum(x=>x.vol['差あり']),none:sum(x=>x.vol['日足なし'])
 }
}
function compare(data,key,cost){
 const chosen=modeId(key),table={},items=[];
 for(const id of [...compareIds,'strict']){
   const batch=data.map(([code,obs])=>metrics(code,obs,id,cost));
   table[id]=coverageStats(batch);
   if(id===chosen)items.push(...batch)
 }
 return {chosen,items,table};
}
function diagnostic(items,key,table){
 const id=modeId(key);
 const lines=['Invest Replay 0.5　件数のみ　選択中 '+experimentsById[id].label+'　各銘柄1日1回'];
 if(table){
   lines.push('判定幅×観測上限\t収録\t判定\t買い\t決済\t決済不明\t0.2共通\t追加\t対象外に変化\t上昇継続該当\t上昇継続試算\t回復該当\t回復試算\t買い60秒超\t売り60秒超\t試算0の銘柄数');
   for(const name of [...compareIds,'strict']){
     const t=table[name];
     lines.push([experimentsById[name].label,t.total,t.assessed,t.entered,t.valid,t.unresolved,t.common,t.gained,t.lost,t.upCalls,t.up,t.recoveryCalls,t.recovery,t.delayedBuy,t.delayedSell,t.zeros].join('\t'));
   }
 }
 lines.push(['銘柄','収録日数','0.1試算可','0.2試算可','選択条件の試算可','0.2共通','追加','対象外に変化','判定可','買い観測可','売り観測不足','上昇継続の試算数','VWAP回復の試算数',...statuses.map(s=>'出来高'+s),'除外理由と日数'].join('\t'));
 for(const x of items){
   const [a,b,c]=x.stats;
   lines.push([x.code,x.rows.length,x.old,x.now,x.valid,x.common,x.gained,x.lost,a.triggered,a.entered,a.unresolved,b.n,c.n,...statuses.map(s=>x.vol[s]),x.why.map(([k,n])=>reasons[k]+' '+n+'日').join('、')||'なし'].join('\t'));
 }
 return lines.join('\n');
}

// Invest Replay 0.5. T-0038. Illustrative in-browser research, no order routing.
const titles4=['候補選び','検証','最終確認'];
const blockedReasons=new Set(['multi','bad','unit','edge']);
const strategies=compareIds.flatMap((id,i)=>[1,2].map(rule=>({id,rule,order:2*i+rule-1})));
function phaseDates(sources){
 const ds=new Set();
 for(const f of sources)if(f.tick&&f.code&&!f.error)for(const r of f.days)ds.add(r.day);
 const dates=[...ds].sort(),a=Math.floor(dates.length/2),b=Math.floor(3*dates.length/4);
 return [dates.slice(0,a),dates.slice(a,b),dates.slice(b)]
}
function armPeriod(obs,arm,cost){
 let days=0,noInputs=0,skips=0,missBuy=0,missExit=0,lateBuy=0,lateExit=0;
 const path=[];
 for(const r of obs){
   const x=r.trials[arm.id];
   if(blockedReasons.has(x.reason))continue;
   days++;
   if(x.signal===null){noInputs++;continue}
   if(arm.rule&&x.signal!==arm.rule){skips++;continue}
   if(!x.bt){missBuy++;path.push({day:r.day,reason:x.reason});continue}
   if(x.bt>'09:16:00')lateBuy++;
   if(x.reason||!x.st){missExit++;path.push({day:r.day,reason:x.reason||'sell',bt:x.bt,entry:x.entry});continue}
   if(x.st>'09:31:00')lateExit++;
   path.push({day:r.day,reason:'',entry:x.entry,exit:x.exit,bt:x.bt,st:x.st,net:pnl(x,cost)})
 }
 const completed=path.filter(e=>!e.reason),n=completed.length,unknown=missBuy+missExit;
 const cents=completed.map(e=>Math.round(e.net*100));
 const total=cents.reduce((a,b)=>a+b,0),peak=n?cents.reduce((a,b)=>Math.max(a,b)):null;
 const avg=n?total/(100*n):null;
 const se=n>1?Math.sqrt(completed.reduce((s,x)=>s+(x.net-avg)**2,0)/(n*(n-1))):null;
 const trim=n>1&&!unknown?(total-peak)/100:null;
 const net=days&&!unknown?total/100:null;
 const status=!days?'対象日なし':unknown?'観測不足':n<3?'件数不足':trim>0?'候補条件内':'見送り';
 let balance=0,high=0,drawdown=0;
 for(const c of cents){balance+=c;high=Math.max(high,balance);drawdown=Math.max(drawdown,high-balance)}
 return {arm,days,noInputs,skips,path,calls:path.length,missBuy,missExit,unknown,lateBuy,lateExit,n,avg,se,
   wins:cents.filter(c=>c>0).length,net,trim,drawdown:n&&!unknown?drawdown/100:null,
   meanDay:net===null?null:net/days,status,enough:n>=20&&!unknown}
}
function fitOneStock(train,cost){
 // The later two periods are never available here.
 const options=strategies.map(v=>armPeriod(train,v,cost));
 const eligible=options.filter(x=>x.status==='候補条件内')
   .sort((a,b)=>b.trim-a.trim||b.n-a.n||a.arm.order-b.arm.order);
 const pick=eligible[0]??null,maxComplete=Math.max(...options.map(x=>x.n));
 let result,reason;
 if(pick){result='仮候補';reason='最大利益の1回を除いても '+yen(pick.trim)}
 else if(!options[0].days){result='判定不能';reason='前半に使える日がありません'}
 else if(options.some(x=>x.status==='見送り')){result='見送り';reason='比較できた案で利益が残りません'}
 else if(options.some(x=>x.unknown&&x.calls>=3)){result='観測不足';reason='売買の記録が不足しています'}
 else{result='件数不足';reason='最多でも '+maxComplete+'回の完了'}
 return {options,pick,reason,result,maxComplete}
}
function researchOne(code,obs,splits,cost){
 const records=new Map(obs.map(r=>[r.day,r]));
 const parts=splits.map(a=>a.map(d=>records.get(d)).filter(Boolean));
 const fit=fitOneStock(parts[0],cost);
 const arm=fit.pick?.arm;
 const periods=arm?[fit.pick,...parts.slice(1).map(rs=>armPeriod(rs,arm,cost))]:[];
 const control=arm?parts.map(rs=>armPeriod(rs,{id:arm.id,rule:0},cost)):[];
 const flag=!arm?fit.result:periods.slice(1).some(p=>p.unknown)?'観測不足':
   periods.slice(1).some(p=>p.n<3)?'件数不足':
   periods.slice(1).some(p=>p.status!=='候補条件内')?'再現せず':'再確認候補';
 return {code,...fit,flag,periods,control,counts:parts.map(rs=>rs.length),
    usable:parts.map(rs=>rs.filter(r=>!blockedReasons.has(r.reason)).length),
    comparable:!!arm&&periods.every(p=>p.enough),days:obs.length}
}
function reviewAll(data,splits,cost){
 const models=data.map(([code,obs])=>researchOne(code,obs,splits,cost));
 return {models,found:models.filter(x=>x.pick).length,repeat:models.filter(x=>x.flag==='再確認候補').length,
    skip:models.filter(x=>x.result==='見送り').length,insufficient:models.filter(x=>!x.pick&&x.result!=='見送り').length,
    with20:models.filter(x=>x.comparable).length}
}
function countSummary(review,splits){
 const rows=['Invest Replay 0.5　検証件数のみ　対象 '+review.models.length+'銘柄',
   '期間（日数）　候補選び '+splits[0].length+'　検証 '+splits[1].length+'　最終確認 '+splits[2].length,
   '銘柄\t前半収録\t前半対象\t前半最多完了\t仮候補の有無\t候補の前半完了\t検証完了\t検証買い不明\t検証決済不明\t最終完了\t最終買い不明\t最終決済不明'];
 for(const x of review.models){
   const [a,b,c]=x.periods;
   rows.push([x.code,x.counts[0],x.usable[0],x.maxComplete,x.pick?'あり':'なし',
     a?.n,b?.n,b?.missBuy,b?.missExit,c?.n,c?.missBuy,c?.missExit].join('\t'))
 }
 return rows.join('\n')
}



let renderedReview=null;
function reasonFor(p){
 if(!p.days)return '対象日なし';
 if(p.unknown)return [p.missBuy?'買い不明 '+p.missBuy+'回':'',p.missExit?'決済不明 '+p.missExit+'回':''].filter(Boolean).join('・');
 if(!p.calls)return p.noInputs===p.days?'判定材料なし':'該当なし';
 if(p.n<3)return '件数不足';
 return p.trim>0?'比較対象':'利益残らず'
}
function summaryValue(p){
 if(!p||!p.days)return '—';
 if(p.unknown)return '集計保留';
 if(!p.n)return p.noInputs===p.days?'判定材料なし':'該当なし';
 return yen(p.net)
}
function tuple(parent,label,value,hint,cls){
 const b=el('div',null,'tuple');b.append(el('small',label),el('b',value,cls||''));
 if(hint)b.append(el('small',hint));parent.append(b)
}
function miniTable(names){
 const frame=el('div',null,'deck choiceDeck'),table=el('table',null,'choiceTable');
 const thead=el('thead'),row=el('tr'),tbody=el('tbody');
 for(const name of names){const th=el('th',name);th.setAttribute('scope','col');row.append(th)}
 thead.append(row);table.append(thead,tbody);frame.append(table);return {frame,tbody}
}
function tabRow(body,cells,cls=''){
 const tr=el('tr',null,cls);
 for(const v of cells)tr.append(el('td',v));
 body.append(tr)
}
function planDay(arm){
 const cfg=experimentsById[arm.id];
 const signal=arm.rule===1?'前半のVWAPが基準を上回り、後半が前半を上回る':'前半のVWAPが基準を下回り、後半が基準を上回る';
 return '9時15分の判定　'+(cfg.wide?'9時00〜08分台を基準、09〜11分台と12〜14分台を比較。':'9時00〜12分台を基準、13分台と14分台を比較。')+
  signal+'場合にだけ試算します。買いは9時15分01秒、売りは9時30分01秒から各'+(cfg.wait?'180':'60')+'秒以内の最初の約定秒です。'
}
function drawChoiceDetails(box,x,cost){
 const area=el('div',null,'choiceInner');
 area.append(el('b','候補選びの内訳　'+x.usable[0]+'日が対象'),el('small','前半の該当日で買いまたは売りが不明の場合、合計額による比較を保留します。単位は100株、往復費用は'+yen(cost)+'です。'));
 const grid=miniTable(['条件','判定幅 × 上限','該当','完了','買い不明','決済不明','合計','最大利益を除く','扱い']);
 for(const p of x.options){
   tabRow(grid.tbody,[titles[p.arm.rule],experimentsById[p.arm.id].label,p.calls,p.n,p.missBuy,p.missExit,summaryValue(p),
     p.n>=3&&p.trim!==null?yen(p.trim):'—',p===x.pick?'仮候補':reasonFor(p)],p===x.pick?'chosen':'')
 }
 area.append(grid.frame);
 if(x.pick){
   area.append(el('b',titles[x.pick.arm.rule]+'　'+experimentsById[x.pick.arm.id].label),el('p',planDay(x.pick.arm)));
   const auditGrid=miniTable(['期間','対象日','完了／該当','合計','日平均','1回平均','標準誤差','最大下落','条件なし合計']);
   const notes=el('div');
   for(const [i,p] of x.periods.entries()){
     tabRow(auditGrid.tbody,[titles4[i],p.days,p.n+' / '+p.calls,summaryValue(p),yen(p.meanDay),yen(p.avg),yen(p.se),yen(p.drawdown),summaryValue(x.control[i])]);
     notes.append(el('small',titles4[i]+'　利益 '+p.wins+'回　判定材料不足 '+p.noInputs+'日　条件不成立 '+p.skips+'日　買い不明 '+p.missBuy+'回　決済不明 '+p.missExit+'回　60秒超の買い '+p.lateBuy+'回・売り '+p.lateExit+'回'))
   }
   area.append(auditGrid.frame,notes,el('small','「条件なし」は同じ判定幅と観測上限です。日平均と1回平均では分母が異なります。'));
   const cases=el('details',null,'paths');
   cases.append(el('summary','条件に該当した日の明細'));
   for(const [i,p] of x.periods.entries())for(const d of p.path){
     const rec=el('div',null,'record');
     rec.append(el('b',d.day+'　'+titles4[i]+'　'));
     if(d.bt)rec.append(el('span',d.bt+' 買 '+yen(d.entry)+'　'));
     rec.append(d.reason?el('span',reasons[d.reason]||'観測不足','flag'):el('span',d.st+' 売 '+yen(d.exit)+'　差引 '+yen(d.net)));
     cases.append(rec)
   }
   area.append(cases)
 }else area.append(el('p',x.reason+'。検証・最終確認で別の案への選び直しは行いません。'));
 box.append(area)
}
function renderChoiceRow(x,cost){
 const row=el('details',null,'choiceLine'),head=el('summary',null,'choiceHead');
 tuple(head,x.code,nameFor(x.code),x.days+'日収録');
 tuple(head,x.pick?'仮候補':'前半の判定',x.pick?titles[x.pick.arm.rule]:x.result,x.pick?experimentsById[x.pick.arm.id].label:x.reason,x.pick?'accent':'');
 for(let i=0;i<3;i++){
   const p=x.periods[i];
   const hint=!p?x.usable[i]+'日が対象':p.unknown?reasonFor(p):p.days?p.n+'回完了 ／ '+p.days+'日':'';
   tuple(head,titles4[i],summaryValue(p),hint,p?.unknown?'flag':'')
 }
 const status=x.pick?x.flag:'候補なし';
 tuple(head,'後の2期間',status,x.pick?(x.comparable?'標本条件のみ充足':'実戦未検証'):'選び直しなし',status==='再確認候補'?'accent':'');
 row.append(head);
 row.ontoggle=()=>{if(row.open&&row.children.length===1)drawChoiceDetails(row,x,cost)};
 return row
}
function listChoices(){
 const box=$('choices');box.replaceChildren();
 if(!renderedReview)return;
 const {review,cost}=renderedReview,filter=$('pickFilter').value||'all';
 const subset=review.models.filter(x=>filter==='all'||filter==='picked'&&x.pick||filter==='unresolved'&&['件数不足','観測不足','判定不能'].includes(x.flag)||filter==='skip'&&x.result==='見送り');
 for(const x of [...subset.filter(m=>m.pick),...subset.filter(m=>!m.pick)])box.append(renderChoiceRow(x,cost));
 if(!subset.length)box.append(el('p','この表示条件に該当する銘柄はありません。'))
}
function clearReview(){
 renderedReview=null;
 for(const k of ['choices','phaseLine','choiceStats'])$(k).replaceChildren();
 $('researchNote').textContent='';$('countsBox').hidden=$('countsNote').hidden=true;$('countsBox').value='';$('countsButton').disabled=true;
}
function drawResearch(data,cost,dates){
 const review=reviewAll(data,dates,cost);
 renderedReview={review,cost};
 for(const [i,d] of dates.entries())tuple($('phaseLine'),titles4[i],d.length+'日',!d.length?'対象日なし':d.length===1?d[0]:d[0]+' 〜 '+d.at(-1));
 for(const [k,n] of [['対象銘柄',review.models.length],['仮候補あり',review.found],['見送り',review.skip],['前半の件数・観測不足',review.insufficient]])tuple($('choiceStats'),k,n+'銘柄','');
 $('researchNote').textContent=dates.some(ds=>!ds.length)?'3期間に分けるための歩み値が不足しています。':
  '仮候補のうち、残り2期間でも探索条件を満たした銘柄は '+review.repeat+' 件。各期間で20件以上完了した仮候補は '+review.with20+' 件です。実戦での有効性は未検証です。';
 $('countsBox').value=(sampleMode?'架空データ　':'')+countSummary(review,dates);$('countsButton').disabled=false;
 listChoices()
}
function setWorkspace(show){
 const rank=show==='rank',choice=show===true,history=show===false;
 $('ranks').hidden=!rank;$('review').hidden=!choice;$('periodField').hidden=!history;
 $('dateField').hidden=history;$('calendarHint').hidden=history;
 $('historyPanel').hidden=!history;$('share').hidden=!history;
 $('choiceTab').setAttribute('aria-pressed',String(choice));$('allTab').setAttribute('aria-pressed',String(history));
 $('rankTab').setAttribute('aria-pressed',String(rank))
}

// Compare the complete ordered CSV cells within each reported day, including
// repeated rows, not aggregated quantity or the sequence of inferred trades.
async function stampRecords(out){
 if(!out.tick)return out;
 for(const d of out.days){
   const raw=d.sourceRows;
   delete d.sourceRows;
   if(!raw||out.bad||out.coarse||!globalThis.crypto?.subtle)continue;
   try{
     const bytes=new TextEncoder().encode(JSON.stringify(raw));
     const hash=await globalThis.crypto.subtle.digest('SHA-256',bytes);
     d.proof=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
   }catch{ /* Lack of proof leaves the date excluded. */ }
 }
 return out
}
function sameDaySource(tr,day){
 if(tr.length<=1)return {tr};
 const full=tr.filter(({f})=>!(f.n===400000&&day===f.days[0].day));
 if(!full.length)return {tr};
 if(full.some(x=>x.f.bad||x.f.coarse))return {tr};
 const first=full[0];
 if(full.length>1&&(!first.r.proof||!full.every(x=>x.r.proof===first.r.proof)))return {tr};
 return {tr:[first],same:full.length>1,cut:tr.length>full.length}
}

// Replay 0.5 • T-0038, A-0003, A-0004. Historical comparison only.
// One observation per stock per day at most. Never infer a missing trade.
const rankMinimum=20;
function minimumCalendar(n){
 for(let d=3*n;;d++){
   const a=Math.floor(d/2),b=Math.floor(3*d/4);
   if(Math.min(a,b-a,d-b)>=n)return d
 }
}
const minCalendar=minimumCalendar(rankMinimum);
function rankPenalty(k){return Math.sqrt(2*Math.log(8*Math.max(1,k)/.05))}
function rankPeriod(p,len,factor){
 let streak=0,worst=0,loss=0,cash=0;
 for(const d of p.path){
   if(d.reason){streak=0;continue}
   streak=d.net<0?streak+1:0;worst=Math.max(streak,worst);
   loss=Math.max(loss,-d.net);cash=Math.max(cash,100*d.entry)
 }
 const complete=p.n>=rankMinimum&&!p.unknown;
 const missing=Math.max(0,len-p.days);
 const stable=complete&&p.se>1e-10&&Number.isFinite(p.se)&&Number.isFinite(p.avg);
 const score=stable&&!missing?p.avg-factor*p.se:null;
 return {p,needed:Math.max(0,rankMinimum-p.n),missing,stable,complete,score,
   worst:p.unknown||!p.n?null:worst,loss:p.unknown||!p.n?null:loss,cash:p.n?cash:null}
}
function priceBand(obs){
 const t=obs[0];
 if(!t||blockedReasons.has(t.reason)||!t.tail)return 'unknown';
 const band=n=>n<100?'low':n<1000?'three':'high';
 return band(t.tail.low)===band(t.tail.high)?band(t.tail.high):'unknown'
}
function ratePick(x,dates,factor,obs,after,cost){
 const base={x,code:x.code,price:priceBand(obs),points:null,rank:null,seq:null,factor,
  after:!after.length||!x.pick?null:armPeriod([...after].reverse(),x.pick.arm,cost),detail:[],stage:[],
  missingBuy:0,missingExit:0,unknown:0,volume:{match:0,other:0},noSignal:0};
 for(const r of obs)if(!blockedReasons.has(r.reason)){
   if(r.volume==='一致')base.volume.match++;else base.volume.other++
 }
 if(!x.pick)return {...base,state:'none',status:x.result,reason:x.reason};
 const checks=x.periods.map((p,i)=>rankPeriod(p,dates[i].length,factor));
 base.stage=checks;
 const [train,v,f]=checks;
 const details=base.detail;
 base.totalValidation=v.p.n+f.p.n;base.small=Math.min(v.p.n,f.p.n);
 for(const [i,t] of checks.entries()){
   const {p}=t;
   base.missingBuy+=p.missBuy;base.missingExit+=p.missExit;base.noSignal+=p.noInputs;
   const bits=[];
   if(p.missBuy)bits.push('買い不明 '+p.missBuy+'回');
   if(p.missExit)bits.push('決済不明 '+p.missExit+'回');
   if(i&&t.missing)bits.push('共通日で収録なし・除外 '+t.missing+'日');
   if(t.needed)bits.push('完了 '+p.n+' / '+rankMinimum+'回');
   if(i&&t.complete&&!t.stable)bits.push('ばらつきの評価不可');
   if(i&&t.score!==null&&t.score<=0)bits.push('誤差を引くと0円以下');
   if(i&&t.worst>=5)bits.push('5連敗以上');
   if(i&&t.complete&&p.trim<=0)bits.push('最大利益を除くと0円以下');
   if(bits.length)details.push(titles4[i]+'　'+bits.join('、'))
 }
 base.unknown=base.missingBuy+base.missingExit;
 const result=(state,status,reason,points=null)=>({...base,state,status,reason,points});
 if(base.unknown)return result('wait','観測不足',[base.missingBuy?'買い不明 '+base.missingBuy+'回':'',base.missingExit?'決済不明 '+base.missingExit+'回':''].filter(Boolean).join('・'));
 if(v.missing||f.missing)return result('wait','収録を確認','後の2期間に収録なし・除外 '+(v.missing+f.missing)+'日');
 if(!checks.every(t=>t.complete))return result('wait','件数不足','各期間で完了20回が必要');
 if(!v.stable||!f.stable)return result('wait','誤差不明','検証または最終確認でばらつきが不足');
 if(v.p.trim<=0||v.score<=0)return result('skip','見送り','検証で利益が残らず');
 if(f.p.trim<=0||f.score<=0)return result('skip','保留','最終確認で利益が残らず');
 if(v.worst>=5||f.worst>=5)return result('skip','保留','後の期間で5連敗以上');
 const points=Math.round(v.score*10)/10;
 if(points<=0)return result('skip','見送り','検証の評価額が表示精度で0円');
 return result('rank','順位対象','検証と最終確認で基準を通過',points)
}
function orderCandidates(all){
 // The final check can veto an entry. It never supplies its ordering value.
 const cmp=(a,b)=>a.code.localeCompare(b.code);
 const ranked=all.filter(a=>a.state==='rank').sort((a,b)=>b.points-a.points||cmp(a,b));
 ranked.forEach((x,i)=>{x.rank=i&&ranked[i-1].points===x.points?ranked[i-1].rank:i+1});
 // Research queue is deliberately independent of P&L and score, with missing trades last.
 const wait=all.filter(a=>a.state==='wait').sort((a,b)=>
    a.unknown-b.unknown||b.small-a.small||b.totalValidation-a.totalValidation||cmp(a,b));
 wait.forEach((x,i)=>x.seq=i+1);
 return {ranked,wait,stopped:all.filter(a=>a.state==='skip'),others:all.filter(a=>a.state==='none')}
}
function calendarInfo(sources,through){
 const full=phaseDates(sources).flat();
 const ds=through?full.filter(d=>d<=through):full;
 const a=Math.floor(ds.length/2),b=Math.floor(3*ds.length/4);
 return {through,ds,full,splits:[ds.slice(0,a),ds.slice(a,b),ds.slice(b)],future:full.slice(ds.length)}
}
function scoreStocks(universe,cal,cost){
 const {through,splits}=cal;
 const stocks=universe.map(([code,obs])=>{
   const past=through?obs.filter(r=>r.day<=through):obs;
   const after=through?obs.filter(r=>r.day>through):[];
   return {code,past,after}
 }).filter(s=>s.past.length);
 const factor=rankPenalty(stocks.length);
 const rows=stocks.map(s=>ratePick(researchOne(s.code,s.past,splits,cost),splits,factor,s.past,s.after,cost));
 return {...orderCandidates(rows),rows,factor,cal,cost}
}

let rankReport=null;
const bandText={low:'100円未満',three:'3桁',high:'1,000円以上',unknown:'株価帯不明'};
function clearRanks(){
 rankReport=null;
 for(const k of ['rankTitle','rankFactors','rankCalendar','rankScope','rankExplain','rankList','queue','stopped','rest','calendarHint','overlapNote'])$(k).replaceChildren();
 $('rankBody').hidden=true;
}
function dayLabel(ds){
 return !ds.length?'対象日なし':ds.length===1?ds[0]:ds[0]+' 〜 '+ds.at(-1)
}
function marks(p){return p.n+' / '+p.calls+'回'}
function gapsText(p){
 if(!p)return '—';
 const bits=[];
 if(p.missBuy)bits.push('買い '+p.missBuy);
 if(p.missExit)bits.push('決済 '+p.missExit);
 return bits.length?bits.join('・'):'なし'
}
function showLedger(area,p,label){
 const events=el('details',null,'paths');events.append(el('summary',label+'　'+p.calls+'回'));
 if(!p.path.length)events.append(el('small','該当日なし'));
 for(const e of p.path){
   const line=el('div',null,'record');
   line.append(el('b',e.day+'　'));
   if(e.bt)line.append(el('span',e.bt+' 買 '+yen(e.entry)+'　'));
   line.append(e.reason?el('span',reasons[e.reason]||'観測不足','flag'):el('span',e.st+' 売 '+yen(e.exit)+'　差引 '+yen(e.net)));
   events.append(line)
 }
 area.append(events)
}
function explainRank(elm,row,board){
 const {x,detail,stage,after}=row,{cost,cal}=board;
 if(!x.pick){drawChoiceDetails(elm,x,cost);return}
 const inside=el('div',null,'rInside');
 inside.append(el('p',planDay(x.pick.arm)+' 100株、往復費用 '+yen(cost)+'。'));
 const table=miniTable(['期間','完了／該当','不明（回）','合計','1回平均','標準誤差','評価額','最大下落','最大連敗']);
 for(const [i,t] of stage.entries()){
   const p=t.p;
   tabRow(table.tbody,[titles4[i],marks(p),gapsText(p),summaryValue(p),p.unknown?'—':yen(p.avg),p.unknown?'—':yen(p.se),i?yen(t.score):'—',yen(p.drawdown),t.worst===null?'—':t.worst+'回'])
 }
 inside.append(table.frame,el('small','評価額は検証・最終確認で必要件数と記録がそろった場合に表示します。共通日数は '+cal.splits.map(d=>d.length).join(' / ')+'日。'));
 for(const line of detail)inside.append(el('small',line,'flag'));
 if(!detail.length)inside.append(el('small',row.reason));
 inside.append(el('small','日足の出来高一致 '+row.volume.match+'日、それ以外 '+row.volume.other+'日。判定材料不足 '+row.noSignal+'日。'));
 const uncertain=stage.flatMap((t,i)=>t.p.path.filter(d=>d.reason).map(d=>titles4[i]+'　'+d.day+'　'+reasons[d.reason]));
 if(uncertain.length){
   const list=el('div',null,'record');list.append(el('b','観測できなかった日'));
   for(const s of uncertain)list.append(el('small',s,'flag'));
   list.append(el('small','元の記録を確認してください。観測時間内に約定そのものがなかった可能性があります。'));
   inside.append(list)
 }
 if(after){
   inside.append(el('p','追加検証　'+dayLabel(cal.future)+'　'+after.days+'日が対象。完了 '+marks(after)+'　合計 '+summaryValue(after)+'　不明 '+gapsText(after)));
   showLedger(inside,after,'基準日後の明細')
 }
 const history=el('details',null,'paths');history.append(el('summary','候補を選んだ根拠と全明細'));
 history.ontoggle=()=>{if(history.open&&history.children.length===1)drawChoiceDetails(history,x,cost)};
 inside.append(history);
 elm.append(inside)
}
function rankEntry(row,board){
 const root=el('details',null,'rEntry'),head=el('summary',null,'rHead');
 const {x,stage,after}=row;
 tuple(head,(row.rank?row.rank+'位　':'')+row.code,nameFor(row.code),x.days+'日収録　·　'+bandText[row.price],row.rank?'accent':'');
 if(x.pick){
   tuple(head,'仮候補',titles[x.pick.arm.rule],experimentsById[x.pick.arm.id].label);
   const [a,v,f]=stage;
   if(row.rank)tuple(head,'検証の評価額',yen(row.points),'1回あたり','accent');
   else tuple(head,'完了回数',stage.map(s=>s.p.n).join(' / ')+'回','前半・検証・最終');
   if(after){
     tuple(head,'基準日後',summaryValue(after),after.n+'回完了・不明 '+after.unknown+'回',after.unknown?'flag':'')
   }else{
     tuple(head,'検証　·　'+v.p.n+'回',summaryValue(v.p),'最終　'+summaryValue(f.p),v.p.unknown||f.p.unknown?'flag':'')
   }
   const hint=row.rank?'検証 '+v.p.n+'回・最終 '+f.p.n+'回':row.reason;
   tuple(head,row.rank?'最終確認の評価額':'判定',row.rank?yen(f.score):row.status,hint,row.unknown?'flag':'');
 }else{
   tuple(head,'前半の判定',x.result,'仮候補なし');
   tuple(head,'前半で最多',x.maxComplete+'回完了',x.usable[0]+'日が対象');
   tuple(head,'判定できた案',x.options.filter(p=>p.n>=3&&!p.unknown).length+' / 8案','3回以上・不明なし');
   tuple(head,'理由',x.reason,'開いて8案を確認')
 }
 root.append(head);
 root.ontoggle=()=>{if(root.open&&root.children.length===1)explainRank(root,row,board)};
 return root
}
function drawBlock(key,rows,title,subtitle,board,fold=false){
 const root=$(key);root.replaceChildren();if(!rows.length)return;
 const panel=fold?el('details'):el('section');
 if(fold)panel.append(el('summary',title+'　'+rows.length+'銘柄'));
 else{
   const line=el('div',null,'rCaption');
   line.append(el('h3',title+'　'+rows.length+'銘柄'));
   if(subtitle)line.append(el('small',subtitle));
   panel.append(line)
 }
 const wrap=el('div',null,'rankRows');
 for(const row of rows)wrap.append(rankEntry(row,board));
 panel.append(wrap);root.append(panel)
}
function redrawRanks(){
 if(!rankReport)return;
 const {board,visible}=rankReport,{cal}=board;
 const band=$('band').value||'all';
 const match=x=>visible.has(x.code)&&(band==='all'||x.price===band);
 const shown=board.rows.filter(match),r=board.ranked.filter(match),w=board.wait.filter(match),s=board.stopped.filter(match),other=board.others.filter(match);
 const title=$('rankTitle'),stats=$('rankFactors'),descr=$('rankCalendar');
 stats.replaceChildren();descr.replaceChildren();
 title.textContent=!shown.length?'該当銘柄なし':r.length?'投資順位　'+r.length+'銘柄':board.ranked.length?'表示範囲に順位なし':'投資順位は保留';
 tuple(stats,'表示銘柄',shown.length+'銘柄','全体 '+board.rows.length+'銘柄');
 tuple(stats,'仮候補',shown.length-other.length+'銘柄','前半の8案から選択');
 tuple(stats,'順位の基準を通過',r.length+'銘柄','実戦未検証',r.length?'accent':'');
 const n=cal.ds.length,lengths=cal.splits.map(ds=>ds.length);
 const short=n<minCalendar;
 descr.append(el('b',n+'日分　'+titles4.map((s,i)=>s+' '+lengths[i]+'日').join('　')));
 if(short){
   descr.append(el('small','1日1回、各期間20回以上のため、毎日完了しても最低'+minCalendar+'日が必要です。あと最低'+(minCalendar-n)+'日。条件に該当しない日や観測不足があれば、さらに日数が必要です。'))
 }else{
   descr.append(el('small','各期間20回以上の完了が必要です。検証・最終確認の両方で誤差を引いても利益が残る案を比較します。'))
 }
 if(cal.through)descr.append(el('small','基準日までの '+n+'日で固定。以後の '+cal.future.length+'日は追加検証のみに使います。期間を延ばして再選定するときは「最新日まで」を選択してください。','accent'));
 $('rankScope').textContent=!shown.length?'対象と株価帯を確認してください':r.length?'検証期間の評価額が高い順':w.length?'仮候補の検証状況':s.length?'順位基準を満たす案はありません':'前半の候補選びを通過した案はありません';
 $('rankExplain').textContent='株価帯は最終記録から分類。絞り込んでも全体順位は変わりません。銘柄を開くと内訳を確認できます。';
 const core=board.factor.toLocaleString('ja-JP',{minimumFractionDigits:2,maximumFractionDigits:2});
 drawBlock('rankList',r,'投資順位（過去検証）','1回平均から標準誤差の約'+core+'倍を控除',board);
 drawBlock('queue',w,'追加検証の優先順','不明が少なく、後の2期間で完了数がそろう順。損益額は使いません。',board);
 drawBlock('stopped',s,'基準未達','最終確認の結果も含めて表示',board);
 drawBlock('rest',other,'仮候補なし　見送り '+other.filter(a=>a.status==='見送り').length+'銘柄・不足等 '+other.filter(a=>a.status!=='見送り').length+'銘柄　計','',board,!!(r.length+w.length+s.length))
}
function setDateChoices(){
 const select=$('through'),old=select.value,dates=phaseDates(files).flat();
 const option=el('option','最新日まで');option.value='';
 select.replaceChildren(option);
 for(const date of [...dates].reverse()){const opt=el('option',date);opt.value=date;select.append(opt)}
 select.value=dates.includes(old)?old:'';
 return calendarInfo(files,select.value)
}
function drawAllResearch(universe,data,cost,cal){
 const board=scoreStocks(universe,cal,cost),visible=new Set(data.map(x=>x[0]));
 rankReport={board,visible};$('rankBody').hidden=false;
 const through=cal.through;
 const historical=data.map(([code,obs])=>[code,through?obs.filter(t=>t.day<=through):obs]).filter(pair=>pair[1].length);
 const p=cal.splits;
 $('calendarHint').textContent=through?'基準日 '+through+' までの資料で選定。以降 '+cal.future.length+'日分は順位と候補選びに不使用。':'';
 const days=data.flatMap(([,obs])=>obs);
 const same=days.filter(r=>r.same).length,cut=days.filter(r=>r.cut).length,clash=days.filter(r=>r.reason==='multi').length;
 $('overlapNote').textContent=same||cut||clash?'全収録期間の重なり　同一内容を1回使用 '+same+'日　40万行の最古日を別ファイルで確認 '+cut+'日　複数記録で除外 '+clash+'日（延べ）':'';
 drawResearch(historical,cost,p);
 redrawRanks()
}

function yen(v){return v==null?'—':v.toLocaleString('ja-JP',{maximumFractionDigits:2})+'円'}
const nameFor=code=>sampleMode?'架空銘柄 '+(Number(code[2])+1):names.get(code)||'銘柄名未登録';
function explain(day){
 if(day.why==='sell'||day.why==='smallSell')return '決済不明　'+reasons[day.why];
 if(day.why)return '除外　'+reasons[day.why];
 return '試算可';
}
function fillDetails(box,x,cost,mode){
 const more=el('div');
 const breakdown=x.why.map(([k,n])=>reasons[k]+' '+n+'日').join(' ／ ');
 more.append(el('div','0.1で試算可 '+x.old+'日　／　0.2で試算可 '+x.now+'日　／　選択中 '+x.valid+'日　｜　'+(breakdown||'除外なし'),'totals'));
 const counts=x.stats.map((s,i)=>titles[i]+' '+s.triggered+' → '+s.entered+' → '+s.n+'回');
 more.append(el('small','判定対象 '+x.assessed+'日　｜　条件該当 → 買い観測 → 決済観測　　'+counts.join('　／　')));
 for(const r of x.rows){
   const row=el('div',null,'dated'),day=el('div',r.day),info=el('div');
   let v=r.volume;
   if(r.volume==='差あり')v+='　'+(r.delta>0?'+':'')+r.delta.toLocaleString('ja-JP')+'株';
   const label=r.assessable?(r.signal?titles[r.signal]:'条件なしのみ')+'　':'';
   const note=(r.same?'　複数ファイルで一致':'')+(r.cut?'　40万行の最古日を外し別記録を使用':'')+(r.extra?'　0.2から追加':r.lost?'　0.2では完了':'')+
       (r.assessable&&r.bt>'09:16:00'?'　買い60秒超':'')+(r.assessable&&r.st>'09:31:00'?'　売り60秒超':'');
   const changes=r.why?explain(r):r.bt+' 買 '+yen(r.entry)+'　→　'+r.st+' 売 '+yen(r.exit)+'　差引 '+yen(pnl(r,cost));
   info.append(el('span',label+changes+note,r.why?'flag':''));
   if(r.assessable&&r.why&&r.bt)info.append(el('small',r.bt+' 買 '+yen(r.entry)+'　損益の集計外'));
   row.append(day,el('small','初回 '+(r.first||'判別不可')),el('small','出来高 '+v,r.volume==='差あり'?'flag':''),info);
   more.append(row);
 }
 box.append(more);
}
function resultCell(s,assessed){
 const td=el('td');
 if(!s.n){
   const text=!assessed?'判定不可':!s.triggered?'該当なし':!s.entered?'買い観測不足':'決済不明';
   td.append(el('b',text,'outcome'),el('small','試算 0回'));
   if(s.triggered)td.append(el('small','該当 '+s.triggered+'回'));
 }else{
   td.append(el('b',yen(s.avg)),el('small',s.n+'回 ／ 利益 '+s.wins+'回'),el('small',s.se===null?'1回のみ・誤差不明':'標準誤差 '+yen(s.se),s.se===null?'flag':''));
 }
 if(s.unresolved&&(s.n||s.triggered!==s.unresolved))td.append(el('small','決済不明 '+s.unresolved+'回','flag'));
 return td;
}
function resultPair(x,cost,mode){
 const tr=el('tr'),first=el('td'),dates=el('td'),vol=el('td');
 first.append(el('b',x.code),el('small',nameFor(x.code)));
 dates.append(el('b',x.valid+' / '+x.rows.length+'日',x.valid?'signal':'flag'));
 dates.append(el('small',mode==='observed'?'0.1で完了 '+x.old+'日':'0.2と共通 '+x.common+'日'));
 if(mode!=='observed'&&(x.gained||x.lost))dates.append(el('small','追加 '+x.gained+'日 ／ 除外 '+x.lost+'日'));
 if(x.stats[0].unresolved)dates.append(el('small','決済不明 '+x.stats[0].unresolved+'日','flag'));
 for(const s of statuses)if(x.vol[s])vol.append(el('small',s+' '+x.vol[s]+'日',s==='一致'?'signal':s==='日足なし'?'':'flag'));
 tr.append(first,dates,vol,...x.stats.map(s=>resultCell(s,x.assessed)));
 const detail=el('details'),wide=el('td'),line=el('tr'),head=el('summary',x.code+' の日別明細');
 wide.colSpan=6;
 const [reason,n]=x.why[0]||[];
 head.append(el('small',reason?'主な除外理由　'+reasons[reason]+' '+n+'日'+(x.why.length>1?'　ほか'+(x.why.length-1)+'項目':''):'除外なし'));
 detail.append(head);
 detail.ontoggle=()=>{if(detail.open&&detail.children.length===1)fillDetails(detail,x,cost,mode)};
 wide.append(detail);line.append(wide);return [tr,line]
}
const advice='診断には銘柄コード、件数、除外理由が入ります。ファイル名、約定値、損益は含みません。';
function clearStudy(){
 clearReview();clearRanks();$('inputWarning').hidden=true;$('inputWarning').textContent='';
 $('matrixBody').replaceChildren();$('matrixPanel').hidden=true;$('volumeNote').textContent='';$('selectionNote').textContent='';
 $('experiments').replaceChildren();$('brief').replaceChildren();$('note').textContent='';
 $('diagnosis').hidden=true;$('diagnosis').value='';$('share').disabled=true;$('shareNote').textContent=advice;
}
function showMatrix(table,chosen){
 const body=$('matrixBody');body.replaceChildren();
 for(const id of chosen==='strict'?[...compareIds,'strict']:compareIds){
   const t=table[id],tr=el('tr'),key=el('td'),b=el('button',experimentsById[id].label);
   b.setAttribute('aria-pressed',String(id===chosen));
   b.setAttribute('aria-label',experimentsById[id].label+'で銘柄別の明細を表示');
   b.onclick=()=>{
     $('mode').value=id;renderStudy();
     const next=$('matrixBody').children[[...compareIds,'strict'].indexOf(id)];
     next?.children[0]?.children[0]?.focus?.({preventScroll:true})
   };
   key.append(b);tr.append(key);
   if(id===chosen)tr.className='chosen';
   for(const [value,css] of [[t.assessed,''],[t.entered,''],[t.valid,'count'],[t.unresolved,t.unresolved?'flag':''],[t.zeros,''],[t.up,''],[t.recovery,''],[t.common,''],[t.gained,''],[t.lost,'']])tr.append(el('td',String(value),css));
   body.append(tr)
 }
 $('matrixPanel').hidden=false;
}
function renderStudy(){
 clearStudy();
 const cost=Number($('cost').value),mode=modeId($('mode').value);
 if(!$('cost').value.trim()||!Number.isFinite(cost)||cost<0||cost>1000000||Math.abs(cost*100-Math.round(cost*100))>1e-6){
   $('inputWarning').hidden=false;$('inputWarning').textContent='100株の往復費用を0〜100万円、小数第2位までで入力してください。';return
 }
 const group=Number($('group').value),q=$('filterCode').value.normalize('NFKC').trim().toLowerCase();
 const pool=new Map();
 for(const f of files){
   if(f.error||!f.code)continue;
   if(!pool.has(f.code))pool.set(f.code,[]);
   pool.get(f.code).push(f)
 }
 const data=[],universe=[],cal=setDateChoices();
 for(const code of new Set([...codes,...pool.keys()])){
   if(!pool.has(code))continue;
   const obs=audit(pool.get(code),!!$('collapse').checked);
   if(!obs.length)continue;
   universe.push([code,obs]);
   const priority=focus.includes(code)||extra.includes(code);
   if(group===1&&!priority||group===2&&priority||group===3&&!isExtra(code)||group===4&&!priority&&!isExtra(code)||!(code+' '+nameFor(code)).normalize('NFKC').toLowerCase().includes(q))continue;
   data.push([code,obs]);
 }
 if(!data.length){$('inputWarning').hidden=false;$('inputWarning').textContent='該当する歩み値がありません。対象と絞り込みを確認してください。';return}
 const {items,table}=compare(data,mode,cost),t=table[mode];
 const population=['全銘柄','優先銘柄','比較用・その他','追加銘柄','優先＋追加銘柄'][group];
 $('selectionNote').textContent=population+'から '+t.count+'銘柄を表示中。'+(group===1?' 比較用・その他も見る場合は「対象」を切り替えてください。':'');
 drawAllResearch(universe,data,cost,cal);
 for(const item of items)$('experiments').append(...resultPair(item,cost,mode));
 showMatrix(table,mode);
 const cells=[
   ['判定可 ／ 収録',t.assessed+' / '+t.total,t.count+'銘柄の延べ日数'],
   ['買いを観測',t.entered+'日','判定後の買い不明 '+(t.assessed-t.entered)+'日'],
   ['試算完了',t.valid+'日','0.2と共通 '+t.common+'日'],
   ['決済不明',t.unresolved+'日','平均損益の集計外']
 ];
 for(const [title,val,hint] of cells){
   const box=el('div');box.append(el('small',title),el('b',val),el('small',hint));$('brief').append(box)
 }
 const why=tally(items.flatMap(x=>x.rows),'why');
 const biggest=why.slice(0,3).map(([k,n])=>reasons[k]+' '+n+'日').join(' ／ ');
 const delayed=experimentsById[mode].wait?'　60秒超の観測は買い '+t.delayedBuy+'日、売り '+t.delayedSell+'日。':'';
 $('note').textContent=experimentsById[mode].label+'　'+(biggest?'主な除外理由　'+biggest:'除外なし')+delayed;
 $('volumeNote').textContent='出来高一致 '+t.match+'日　差あり '+t.diff+'日　日足なし '+t.none+'日　重複・未照合 '+(t.total-t.match-t.diff-t.none)+'日';
 $('diagnosis').value=(sampleMode?'架空データ　':'')+diagnostic(items,mode,table).replace('件数のみ','件数のみ　'+population+'のうち'+t.count+'銘柄');$('share').disabled=false;
}
async function copyDiagnostic(){
 const box=$('diagnosis'),text=box.value;
 if(!text)return;
 box.hidden=false;box.select();
 try{
   await navigator.clipboard.writeText(text);
   if(text===box.value)$('shareNote').textContent='表示中の銘柄の診断件数をコピーしました。外部への送信はありません。';
 }catch{
   if(text===box.value)$('shareNote').textContent='下の診断を選択しました。Ctrl+C またはコピー操作で取得できます。'
 }
}

// UI
const $=id=>document.getElementById(id);
function el(tag,text,cls){const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e}
let files=[],generation=0,tab=0,sampleMode=false;
const tabs=['すべて','第一優先','第二優先','比較用','読込済み','要確認'];
const buttons=tabs.map((label,i)=>{
 const b=el('button',label);b.onclick=()=>{tab=i;draw()};$('tabs').insertBefore(b,$('find'));return b;
});
function mapping(group){
 const {key,header,indices}=group[0].schema;
 const panel=el('details',null,'record'),box=el('div',null,'actions'),msg=el('small','','flag');
 panel.append(el('summary','日足の列を指定　同じ形式の '+group.length+' 件'),el('small','対象ファイルがすべて日足の場合に使用します。番号は左からの列番号です。'),box);
 const controls=required.map((name,i)=>{
   const label=el('label'),select=el('select');
   ['未指定',...header.map((s,j)=>(j+1)+'　'+(s||'空欄'))].forEach((s,j)=>{
     const option=el('option',s);option.value=String(j-1);select.append(option)
   });
   select.value=String(Math.max(-1,indices[i]));label.append(el('small',name),select);box.append(label);return select;
 });
 const apply=el('button','この形式の日足を再読込','primary');panel.append(apply,msg);
 apply.onclick=async()=>{
   if($('dir').disabled)return;
   const indices=controls.map(c=>Number(c.value));
   if(indices.includes(-1)||new Set(indices).size!==6){msg.textContent='6項目にそれぞれ異なる列を指定してください。';return}
   const token=++generation;busy(true);$('prog').max=group.length;$('prog').value=0;
   let count=0;
   for(const item of group){
     try{
       const data=await item.source.arrayBuffer();
       if(token!==generation)return;
       const result=scan(decode(data),{key,indices});
       if(result.bad===result.n)throw Error('数値を読み取れません。列の指定を確認してください');
       Object.assign(item,result,{code:identify(item.source.name)});
       delete item.error;delete item.schema;delete item.source;count++;
     }catch(e){item.error=e.message}
     if(token!==generation)return;
     $('prog').value++;
   }
   busy(false);tab=4;$('status').textContent='日足を再読込　成功 '+count+'件　未解決 '+(group.length-count)+'件';draw();
 };
 return panel;
}

function fileRow(f){
 const line=el('div',null,'record');line.append(el('b',f.name));
 if(f.error){line.append(el('div',f.error,'flag'));return line}
 const a=f.days[0],z=f.days.at(-1);
 line.append(el('small',(f.tick?'歩み値':'日足')+'　'+f.n.toLocaleString('ja-JP')+'行　'+f.days.length+'日分'));
 line.append(el('small',a.day+(f.tick?' '+a.lo:'')+' 〜 '+z.day+(f.tick?' '+z.hi:'')));
 for(const issue of f.issues)line.append(el('small',issue,'flag'));
 const input=el('input'),btn=el('button','コードを設定');
 input.value=f.code;input.placeholder='例 1Z0A';input.setAttribute('aria-label','銘柄コード');
 btn.onclick=()=>{
   const code=input.value.trim().normalize('NFKC').toUpperCase();
   if(!/^[0-9][0-9A-Z][0-9][0-9A-Z]$/.test(code)){input.setCustomValidity('銘柄コードを4文字で入力してください');input.reportValidity();return}
   f.code=code;tab=4;$('find').value='';draw();
 };
 input.oninput=()=>input.setCustomValidity('');
 line.append(input,btn);
 return line;
}
function coverage(ds){
 const td=el('td');
 if(ds.length){td.append(el('b',ds.length.toLocaleString('ja-JP')+'日'),el('small',ds[0]+(ds.length>1?' 〜 '+ds.at(-1):'')))}
 else td.append(el('small','未読込'));
 return td;
}
function draw(){
 updateGroups();$('example').disabled=files.length>0||codes.length>0||$('dir').disabled;
 $('run').disabled=!files.some(f=>f.tick&&f.code&&!f.error);
 if(!$('results').hidden){if(!$('run').disabled)renderStudy();else{$('results').hidden=true;clearStudy()}}
 $("output").hidden=true;$("output").value="";$("report").disabled=!files.length;
 const data=[...new Set([...codes,...files.map(x=>x.code).filter(Boolean)])].map(code=>({code,name:nameFor(code),...summarize(files,code)}));
 const stats=$('stats'),list=$('list'),alerts=$('alerts');
 stats.replaceChildren();list.replaceChildren();alerts.replaceChildren();
 $('scope').textContent=codes.length?'銘柄グループに登録した '+codes.length+'銘柄と、読み込んだCSVの収録状況です。':'選択したCSVの収録状況です。';
 for(const [label,n] of [['収録銘柄',data.filter(x=>x.entries.length).length],['歩み値あり',data.filter(x=>x.sorted.length).length],['日足あり',data.filter(x=>x.bars.length).length],['コード確定済みのCSV',files.filter(f=>f.code&&!f.error).length+' 件']]){
   const cell=el('div');cell.append(el('small',label),el('b',n));stats.append(cell)
 }
 const problems=files.filter(f=>f.error||!f.code);
 alerts.hidden=!problems.length;
 if(problems.length){
   alerts.append(el('b','集計対象外　'+problems.length+'件','flag'),el('small','銘柄コードが不明な場合は手動で設定できます。読込エラーの場合はCSVの見出しと文字コードを確認してください。'));
   const formats=new Map();
   for(const f of problems)if(f.schema){
     const key=f.schema.key;if(!formats.has(key))formats.set(key,[]);formats.get(key).push(f)
   }
   for(const group of formats.values())alerts.append(mapping(group));
   for(const f of problems)alerts.append(fileRow(f));
 }
 buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===tab)));
 const q=$('find').value.normalize('NFKC').trim().toLowerCase();
 for(const x of data){
   if(tab>=1&&tab<=3&&!groups[tab-1].includes(x.code)||tab===4&&!x.entries.length||tab===5&&!x.issues.length)continue;
   if(!(x.code+' '+x.name).normalize('NFKC').toLowerCase().includes(q))continue;
   const row=el('tr'),td=el('td'),notes=el('td');
   const label=el(x.entries.length?'summary':'div');
   label.append(el('b',x.code),el('small',x.name));
   if(x.entries.length){
     const details=el('details');details.append(label);
     for(const f of x.entries)details.append(fileRow(f));
     td.append(details);
   }else td.append(label);
   if(!x.issues.length)notes.append(el('strong','検出事項なし'));
   for(const issue of x.issues)notes.append(el('small',issue,x.entries.length?'flag':''));
   for(const ds of [x.gaps,x.overlap])if(ds.length){
     const d=el('details');d.append(el('summary',ds===x.gaps?'日足のみの日付':'時刻が重なる日付'),el('small',ds.join('、')));notes.append(d)
   }
   row.append(td,coverage(x.sorted),coverage(x.bars),notes);list.append(row);
 }
 if(!list.children.length){const r=el('tr'),c=el('td','該当する銘柄はありません');c.colSpan=4;r.append(c);list.append(r)}
}
function decode(buf){
 for(const enc of ['utf-8','shift_jis'])try{return new TextDecoder(enc,{fatal:true}).decode(buf)}catch{}
 throw Error('UTF-8 または Shift-JIS で保存してください');
}
function busy(v){$('example').disabled=v||files.length>0||codes.length>0;if(v){clearStudy();$('results').hidden=true}$('run').disabled=v||!files.some(f=>f.tick&&f.code&&!f.error);$('dir').disabled=$('choose').disabled=v;$('prog').hidden=!v}
async function loadFiles(input){
 if(sampleMode)return;
 const all=[...input.files];input.value='';
 const batch=all.filter(f=>/\.csv$/i.test(f.name)),configs=all.filter(f=>f.name===groupName);
 if(!batch.length&&!configs.length){$('status').textContent='CSVが見つかりませんでした。選んだファイルやフォルダを確認してください。';return}
 const token=++generation,added=[],known=new Set(files.map(f=>f.id).filter(Boolean));
 busy(true);$('prog').max=batch.length||1;$('prog').value=0;
 if(configs.length){
   try{
     if(configs.length!==1||configs[0].size>512000)throw Error('設定ファイルは500 KB以下の1件のみにしてください。');
     const text=decode(await configs[0].arrayBuffer());if(token!==generation)return;
     setGroups(readGrouping(text))
   }catch(e){if(token!==generation)return;setGroups();$('groupStatus').textContent='設定を読み込めません　'+e.message}
 }
 let skip=0;
 for(const [i,file] of batch.entries()){
   if(token!==generation)return;
   const name=file.webkitRelativePath||file.name;
   $('status').textContent=(i+1)+' / '+batch.length+'　'+name;
   try{
     const buf=await file.arrayBuffer();
     const id=globalThis.crypto?.subtle?name+'|'+new Uint8Array(await crypto.subtle.digest('SHA-256',buf)).join('.'):'';
     if(token!==generation)return;
     if(id&&known.has(id))skip++;
     else{
       const scanResult=await stampRecords(scan(decode(buf),null,true));
       if(token!==generation)return;
       added.push({name,code:identify(file.name),id,...scanResult});
       if(id)known.add(id);
     }
   }catch(e){added.push({name,code:'',error:e.message,...(e.schema?{schema:e.schema,source:file}:{})})}
   if(token!==generation)return;
   $('prog').value=i+1;
   await new Promise(resolve=>setTimeout(resolve,0));
 }
 if(token!==generation)return;
 files.push(...added);$('pickFilter').value='all';busy(false);tab=4;$('filterCode').value='';$('find').value='';
 $('status').textContent='今回の読込 '+added.filter(f=>!f.error).length+'件　読込エラー '+added.filter(f=>f.error).length+'件　同じパス・内容の再選択 '+skip+'件（再集計なし）';
 draw();
}
$('reset').onclick=()=>{generation++;files=[];tab=0;sampleMode=false;setGroups();
 $('sampleNotice').hidden=true;$('rankKind').textContent='過去検証';$('pickFilter').value='all';$('band').value='all';$('through').value='';$('collapse').checked=true;setWorkspace('rank');$('mode').value='observed';busy(false);clearStudy();$('filterCode').value='';$('group').value='0';$('find').value=$('folder').value=$('pick').value='';$('status').textContent='表示をクリアしました。元ファイルはそのままです。';draw()};
$('dir').onclick=()=>$('folder').click();$('choose').onclick=()=>$('pick').click();
for(const id of ['folder','pick'])$(id).onchange=()=>loadFiles($(id));
$('find').oninput=draw;
draw();
$('report').onclick=()=>{
 const lines=['銘柄コード,歩み値日数,歩み値開始,歩み値終了,日足日数,日足開始,日足終了,確認事項'];
 for(const code of new Set([...codes,...files.map(f=>f.code).filter(Boolean)])){
   const {sorted:s,bars:b,issues}=summarize(files,code);
   lines.push([code,s.length,s[0],s.at(-1),b.length,b[0],b.at(-1),issues.join('・')].join(','));
 }
 lines.push('読込エラー '+files.filter(f=>f.error).length+'件　コード未設定 '+files.filter(f=>!f.code&&!f.error).length+'件');
 if(sampleMode)lines.unshift('架空データ');$('output').value=lines.join('\n');$('output').hidden=false;$('output').select();
};

$('run').onclick=()=>{$('results').hidden=false;renderStudy()};
$('share').onclick=copyDiagnostic;
$('cost').oninput=$('filterCode').oninput=$('mode').onchange=()=>{if(!$('results').hidden)renderStudy()};

$('group').onchange=()=>{if(!$('results').hidden)renderStudy()};

$('choiceTab').onclick=()=>setWorkspace(true);
$('allTab').onclick=()=>setWorkspace(false);
$('pickFilter').onchange=listChoices;
$('countsButton').onclick=()=>{$('countsBox').hidden=$('countsNote').hidden=false;$('countsBox').select()};
$('rankTab').onclick=()=>setWorkspace('rank');
$('band').onchange=redrawRanks;
$('through').onchange=$('collapse').onchange=()=>{if(!$('results').hidden)renderStudy()};
setWorkspace('rank');

// Fictional price series. The example is kept separate from selected files.
function exampleCSV(k){
 const rows=['日付,時間,約定値,出来高'];
 const times=['09:00:02','09:10:05','09:12:45','09:13:18','09:14:09','09:15:03','09:30:11','15:30:00'];
 const base=[83,320,406,1230][k];
 let n=0;
 for(let i=0;n<85;i++){
   const dt=new Date(Date.UTC(2025,0,6+i));if(dt.getUTCDay()%6===0)continue;
   const day=dt.toISOString().slice(0,10),p=base+(n*7%13)-6;
   const delta=[3,4,3,-2][k]+(n*11%5)-2;
   const prices=[p,p+1,p+2,k===1?p-2:p+3,p+4,p+4,p+4+delta,p+2];
   for(const [j,t] of times.entries()){
     if(k===2&&j===6&&n===80)continue;
     rows.push([day,t,prices[j],100*(1+(j+n)%4)].join(','))
   }
   n++
 }
 return rows.join('\n')
}
function openExample(){
 if(files.length||$('dir').disabled||codes.length)return;
 sampleMode=true;
 files=Array.from({length:4},(_,i)=>({code:'1Z'+i+'A',name:'架空の歩み値 '+(i+1),...scan(exampleCSV(i))}));
 $('sampleNotice').hidden=false;
 $('status').textContent='架空の4銘柄・各85日分を表示中。お手元のCSVを使うには「表示をクリア」を押してください。';
 $('rankKind').textContent='過去検証　·　架空データ';
 $('dir').disabled=$('choose').disabled=true;
 $('filterCode').value=$('find').value='';
 tab=4;draw();$('run').click();
 $('work').scrollIntoView({block:'start'})
}
$('example').onclick=openExample;
