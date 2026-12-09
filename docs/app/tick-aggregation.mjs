function epochSecond(v){
 if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/.test(v))return null;
 const n=Date.parse(v);if(!Number.isFinite(n)||n%1000!==0)return null;
 const m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(Z|[+-]\d{2}:\d{2})$/.exec(v);
 const y=+m[1],mo=+m[2],d=+m[3],leap=y%4===0&&(y%100!==0||y%400===0);
 if(mo<1||mo>12||d<1||d>[31,leap?29:28,31,30,31,30,31,31,30,31,30,31][mo-1]||+m[4]>23||+m[5]>59||+m[6]>59||m[7]!=="Z"&&(+m[7].slice(1,3)>23||+m[7].slice(4)>59))return null;
 return n/1000;
}

function iso(s){return new Date(s*1000).toISOString().replace(".000Z","Z")}

function decimal(v){
 if(typeof v!=="string"||v.length>80||!/^(0|[1-9]\d*)(\.\d+)?$/.test(v))return null;
 const [a,f=""]=v.split(".");return {n:BigInt(a+f),s:f.length};
}

function formatDecimal(n,s){
 if(s===0)return n.toString();
 const a=n.toString().padStart(s+1,"0");return (a.slice(0,-s)+"."+a.slice(-s)).replace(/0+$/,"").replace(/\.$/,"");
}

function gcd(a,b){while(b!==0n){const t=a%b;a=b;b=t}return a}

function ratio(n,d,places=12){
 if(d<=0n)return null;
 const g=gcd(n,d),f=10n**BigInt(places);
 return {decimal:formatDecimal((n*f*2n+d)/(2n*d),places),numerator:(n/g).toString(),denominator:(d/g).toString(),rounding:"half_up",decimal_places:places};
}

function field(v,reasons=[]){return {value:v,quality:v===null?"undefined":"defined",reasons:[...new Set(reasons)]}}

function summarizeRows(rows,scope,uncertain){
 const count=rows.length, validQuantity=r=>r.quantity!==null&&r.quantity>0;
 const validTrade=rows.every(r=>validQuantity(r));
 const validPrice=rows.every(r=>r.price!==null);
 const reasonsFor=(name)=>[...new Set(rows.flatMap(r=>r.issues[name]||[]))];
 const badQ=reasonsFor("quantity"),badP=reasonsFor("price");
 const blank=reason=>field(null,[reason]);
 const fields={open:blank("MISSING_INPUT"),high:blank("MISSING_INPUT"),low:blank("MISSING_INPUT"),close:blank("MISSING_INPUT"),volume:blank("MISSING_INPUT"),turnover:blank("MISSING_INPUT"),trade_count:blank("MISSING_INPUT"),vwap:blank("MISSING_INPUT")};
 const diagnostics={open_candidates:null,close_candidates:null};
 if(!count){
  const reason=scope==="covered_market_interval"?"NO_TRADES":"UNKNOWN_COVERAGE";
  for(const k of Object.keys(fields))fields[k]=blank(reason);
  if(scope==="covered_market_interval"&&!uncertain)for(const k of ["volume","turnover","trade_count"])fields[k]=field("0");
  return {fields,diagnostics};
 }
 // A row is declared a trade by the source. Missing quantity blocks volume/turnover/VWAP;
 // a nonpositive quantity makes the row's trade status uncertain, blocking all trade statistics.
 const zero=rows.some(r=>r.zero);
 if(zero){for(const k of Object.keys(fields))fields[k]=blank("UNCONFIRMED_TRADE");return {fields,diagnostics}}
 fields.trade_count=field(String(count));
 if(validTrade)fields.volume=field(rows.reduce((a,r)=>a+BigInt(r.quantity),0n).toString());
 else fields.volume=field(null,badQ.length?badQ:["MISSING_INPUT"]);
 if(validPrice){
  const scale=rows.reduce((s,r)=>Math.max(s,r.price.s),0);
  const scaled=r=>r.price.n*10n**BigInt(scale-r.price.s);
  let lo=scaled(rows[0]),hi=lo;
  for(const r of rows){const x=scaled(r);if(x<lo)lo=x;if(x>hi)hi=x}
  fields.low=field(formatDecimal(lo,scale));fields.high=field(formatDecimal(hi,scale));
  if(validTrade){
   const volume=BigInt(fields.volume.value), turnover=rows.reduce((a,r)=>a+scaled(r)*BigInt(r.quantity),0n);
   fields.turnover=field(formatDecimal(turnover,scale));
   fields.vwap=field(ratio(turnover,volume*10n**BigInt(scale)));
  }else{fields.turnover=field(null,badQ.length?badQ:["MISSING_INPUT"]);fields.vwap=field(null,badQ.length?badQ:["MISSING_INPUT"])}
 }else for(const k of ["low","high","turnover","vwap"])fields[k]=field(null,[...badP,...(["turnover","vwap"].includes(k)?badQ:[])]);
 // Second precision only; timestamps from different seconds have disjoint possible ranges.
 const first=rows.reduce((a,r)=>Math.min(a,r.time),Infinity),last=rows.reduce((a,r)=>Math.max(a,r.time),-Infinity);
 for(const [name,t] of [["open",first],["close",last]]){
  const extremes=rows.filter(r=>r.time===t);
  if(extremes.some(r=>r.price===null)){fields[name]=field(null,[...new Set(extremes.flatMap(r=>r.issues.price))]);continue}
  const prices=[...new Set(extremes.map(r=>formatDecimal(r.price.n,r.price.s)))];
  prices.sort((a,b)=>{const x=decimal(a),y=decimal(b),s=Math.max(x.s,y.s),i=x.n*10n**BigInt(s-x.s),j=y.n*10n**BigInt(s-y.s);return i<j?-1:i>j?1:0});
  diagnostics[name+"_candidates"]=prices;
  fields[name]=prices.length===1?field(prices[0]):blank("ORDER_AMBIGUOUS");
 }
 return {fields,diagnostics};
}

function aggregateTicks(packet,config){
 // Caller must pass a packet that has passed the observation validator.
 const fail=(code,detail)=>({quality:"invalid",reasons:[code],detail,bars:[],unassigned_rows:[]});
 if(!packet||packet.schema_version!=="0.1"||!Array.isArray(packet.observations)||!Array.isArray(packet.instruments)||!config||typeof config!=="object")return fail("INVALID_INPUT","validated packet and settings required");
 if(packet.dataset_kind==="mixed")return fail("MIXED_DATASET","separate observed and synthetic records first");
 const {observation_id,interval_seconds,segments,mode="exploratory",analysis_as_of=packet.analysis_as_of,coverage_ranges=[],time_precision="unknown",time_basis=null,input_packet_ref=null}=config;
 if(!["exploratory","point_in_time"].includes(mode)||!Number.isSafeInteger(interval_seconds)||interval_seconds<1||interval_seconds>86400||!Array.isArray(segments)||!segments.length||!Array.isArray(coverage_ranges))return fail("INVALID_SETTINGS","mode, interval, explicit segments and coverage ranges required");
 if(time_precision!=="second"||typeof time_basis!=="string"||!time_basis.trim())return fail("UNKNOWN_TIME_PRECISION","confirm second precision from source; no subsecond coercion");
 const matches=packet.observations.filter(o=>o.id===observation_id&&o.kind==="trades");
 if(matches.length!==1)return fail("MISSING_INPUT","select exactly one trades observation");
 const o=matches[0],d=o.data,ins=packet.instruments.find(i=>i.id===o.instrument_id);
 if(!ins||!ins.venue||!ins.currency||!ins.quantity_unit)return fail("UNKNOWN_UNIT","instrument venue/currency/quantity unit required");
 if(!d||!Array.isArray(d.trades))return fail("MISSING_INPUT","trade array missing");
 const tau=analysis_as_of===null?null:epochSecond(analysis_as_of), avail=epochSecond(o.available_at);
 if(analysis_as_of!==null&&tau===null)return fail("INVALID_SETTINGS","as-of must be an explicit whole-second timestamp");
 if(mode==="point_in_time"){
  if(tau===null)return fail("UNKNOWN_AS_OF","analysis cutoff required");
  if(avail===null)return fail("UNKNOWN_AVAILABILITY","observation availability unknown");
  if(avail>tau)return fail("UNAVAILABLE_AS_OF","observation available after cutoff");
  const mt=o.market_time||{},t=epochSecond(mt.value),precision=mt.precision;
  if(t===null||!["second","minute"].includes(precision)||precision==="minute"&&t%60!==0)return fail("UNKNOWN_TIME","observation time range not confirmed");
  if(t+(precision==="minute"?60:1)>tau)return fail("UNAVAILABLE_AS_OF","observation time range not wholly before cutoff");
 }
 const normalize=(a,withBasis=false)=>{
  const result=[];
  for(const x of a){
   const start=epochSecond(x?.start),end=epochSecond(x?.end);
   if(start===null||end===null||end<=start||withBasis&&(!(typeof x.basis==="string")||!x.basis.trim()))return null;
   result.push({start,end,basis:x.basis??null,id:x.id??null});
  }
  return result.sort((x,y)=>x.start-y.start||x.end-y.end);
 };
 const ss=normalize(segments,true),rr=normalize(coverage_ranges,true);
 if(!ss||!rr||ss.some((s,i)=>i>0&&s.start<ss[i-1].end))return fail("INVALID_SETTINGS","segments must be disjoint, ranges and segments require source/basis");
 if(rr.length&&d.coverage!=="full")return fail("CONFLICTING_COVERAGE","full ranges require full source coverage as well");
 // One explicit segment must be confined to a single JST date, except its exclusive midnight end.
 const jstDay=t=>Math.floor((t+9*3600)/86400);
 if(ss.some(s=>jstDay(s.start)!==jstDay(s.end-1)))return fail("INVALID_SETTINGS","segments must not cross JST trading dates");
 if(ss.reduce((n,s)=>n+Math.ceil((s.end-s.start)/interval_seconds),0)>100000)return fail("CAPACITY_LIMIT","at most 100000 bars per call");
 const merged=[];for(const r of rr){const p=merged.at(-1);if(p&&r.start<=p.end)p.end=Math.max(p.end,r.end);else merged.push({start:r.start,end:r.end})}
 const bins=[],boundary=new Map(),starts=new Map();
 for(let j=0;j<ss.length;j++){const s=ss[j];starts.set(j,bins.length);for(let x=s.start;x<s.end;x+=interval_seconds)bins.push({start:x,end:Math.min(x+interval_seconds,s.end),segment_index:j,rows:[]});boundary.set(s.end,{time:s.end,rows:[]})}
 const unassigned=[],globalReasons=[],notes=new Map((o.field_notes||[]).map(n=>[n.path,n.status]));
 const suspect=(path)=>{const parts=path.split("/");for(let n=parts.length;n>=1;n--){const key=parts.slice(0,n).join("/");const status=notes.get(key);if(status&&!["transcribed","user_corrected"].includes(status))return status==="approximate"?"APPROXIMATE_INPUT":"MISSING_INPUT"}return null};
 const locate=t=>{let l=0,r=ss.length-1;while(l<=r){const m=(l+r)>>1,s=ss[m];if(t<s.start)r=m-1;else if(t>=s.end)l=m+1;else return m}return -1};
 let unknownTime=false, future=false;
 for(let i=0;i<d.trades.length;i++){
  const row=d.trades[i],p="/trades/"+i, timeIssue=suspect(p+"/trade_time"),time=timeIssue?null:epochSecond(row.trade_time);
  if(time===null){unknownTime=true;unassigned.push({row_index:i,reason:timeIssue||"UNKNOWN_TIME"});continue}
  if(tau!==null&&time+1>tau){future=true;if(mode==="point_in_time")return fail("UNAVAILABLE_AS_OF","trade time range at/after cutoff: row "+i)}
  const priceIssue=suspect(p+"/price"),quantityIssue=suspect(p+"/quantity"),parsed=priceIssue?null:decimal(row.price);
  const price=parsed&&parsed.n>0n?parsed:null,quantity=!quantityIssue&&Number.isSafeInteger(row.quantity)&&row.quantity>0?row.quantity:null;
  const r={i,time,price,quantity,zero:!quantityIssue&&row.quantity===0,issues:{price:price?[]:[priceIssue||(row.price===null?"MISSING_INPUT":"INVALID_VALUE")],quantity:quantity!==null?[]:[quantityIssue||(row.quantity===null?"MISSING_INPUT":"INVALID_VALUE")]}};
  const j=locate(time);
  if(j>=0){bins[starts.get(j)+Math.floor((time-ss[j].start)/interval_seconds)].rows.push(r)}
  else if(boundary.has(time))boundary.get(time).rows.push(r);
  else unassigned.push({row_index:i,reason:"OUTSIDE_SESSION"});
 }
 if(mode==="point_in_time"&&unknownTime)return fail("UNKNOWN_TIME","trade time unknown: cannot verify historical cutoff");
 if(unknownTime)globalReasons.push("UNKNOWN_TIME");
 if(future)globalReasons.push("UNAVAILABLE_AS_OF");
 if(avail===null)globalReasons.push("UNKNOWN_AVAILABILITY");else if(tau!==null&&avail>tau)globalReasons.push("UNAVAILABLE_AS_OF");
 if(mode==="exploratory")globalReasons.push("EXPLORATORY_ONLY");
 function makeBin(bin){
  const ended=tau===null?"unknown":bin.end<=tau?"ended":bin.start<tau?"ongoing":"future";
  // Full coverage cannot be certified if a row has unknown time or interval extends beyond cutoff.
  const complete=!unknownTime&&ended==="ended"&&merged.some(r=>r.start<=bin.start&&bin.end<=r.end);
  const coverage=complete?"full":d.coverage==="partial"||merged.some(r=>r.start<bin.end&&r.end>bin.start)?"partial":"unknown";
  const scope=complete?"covered_market_interval":"observed_rows";
  const reasons=[];
  if(coverage!=="full")reasons.push(coverage==="partial"?"INCOMPLETE_COVERAGE":"UNKNOWN_COVERAGE");
  if(ended!=="ended")reasons.push("INCOMPLETE_BAR");
  if(unknownTime)reasons.push("UNKNOWN_TIME");
  if(bin.end-bin.start<interval_seconds)reasons.push("SHORT_TERMINAL_INTERVAL");
  const {fields,diagnostics}=summarizeRows(bin.rows,scope,unknownTime);
  // Even a nonempty bin of observed rows is not a confirmed market interval when coverage is unknown.
  return {start:iso(bin.start),end:iso(bin.end),segment_index:bin.segment_index,elapsed:ended,coverage,value_scope:scope,observed_row_count:bin.rows.length,row_indices:bin.rows.map(r=>r.i),market_trade_presence:complete&&!bin.rows.some(r=>r.zero)?(bin.rows.length?"nonempty":"empty"):(bin.rows.some(r=>!r.zero)?"nonempty":"unknown"),fields,diagnostics,reasons};
 }
 const bars=bins.map(makeBin);
 const boundary_events=[...boundary.values()].filter(x=>x.rows.length).map(x=>({time:iso(x.time),classification:"unclassified",observed_row_count:x.rows.length,row_indices:x.rows.map(r=>r.i),...summarizeRows(x.rows,"observed_rows",unknownTime),value_scope:"observed_rows",reasons:["BOUNDARY_UNCLASSIFIED"]}));
 const accounted=bars.reduce((a,x)=>a+x.observed_row_count,0)+boundary_events.reduce((a,x)=>a+x.observed_row_count,0)+unassigned.length;
 if(accounted!==d.trades.length)return fail("INTERNAL_ERROR","row accounting failed");
 return {derived_version:"0.1",feature_id:"bar.ohlcv",definition_version:"0.1",implementation_version:"0.1.0",quality:"defined",dataset_kind:packet.dataset_kind,instrument_id:o.instrument_id,source_observation_ids:[o.id],source_ids:[...o.source_ids],input_packet_ref,available_at:o.available_at,analysis_as_of,parameters:{mode,interval_seconds,time_precision,time_basis,sequence_policy:"unordered_within_second",boundary_policy:"unclassified_endpoint",segments:ss.map(s=>({...s,start:iso(s.start),end:iso(s.end)})),coverage_ranges:rr.map(r=>({...r,start:iso(r.start),end:iso(r.end)}))},units:{price:ins.currency+"/"+ins.quantity_unit,volume:ins.quantity_unit,turnover:ins.currency,trade_count:"trade"},reasons:[...new Set(globalReasons)],source_row_count:d.trades.length,accounted_row_count:accounted,bars,boundary_events,unassigned_rows:unassigned};
}
export {aggregateTicks};
