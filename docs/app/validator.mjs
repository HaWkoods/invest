function validDate(v,kind){
 const m=kind==="date"?/^(\d{4})-(\d{2})-(\d{2})$/.exec(v):/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-]\d{2}:\d{2})$/.exec(v);
 if(!m)return false;const y=+m[1],mo=+m[2],d=+m[3],leap=y%4===0&&(y%100!==0||y%400===0);if(mo<1||mo>12||d<1||d>[31,leap?29:28,31,30,31,30,31,31,30,31,30,31][mo-1])return false;if(kind==="date")return true;
 return +m[4]<24&&+m[5]<60&&+m[6]<60&&(m[7]==="Z"||(+m[7].slice(1,3)<24&&+m[7].slice(4)<60))&&Number.isFinite(Date.parse(v));
}

function esc(s){return String(s).replace(/~/g,"~0").replace(/\//g,"~1")}

function ptr(root,path){if(path==="")return {ok:true,value:root};if(typeof path!=="string"||!path.startsWith("/"))return {ok:false};let v=root;for(const k of path.slice(1).split("/").map(x=>x.replace(/~1/g,"/").replace(/~0/g,"~"))){if(v===null||typeof v!=="object"||!Object.hasOwn(v,k))return {ok:false};v=v[k]}return {ok:true,value:v}}

function shape(s,v,p=""){
 const out=[];const add=m=>out.push({path:p||"/",message:m});
 if(s.anyOf){if(!s.anyOf.some(t=>shape(t,v,p).length===0))add("許容された型・形式に一致しません");return out}
 if(s.oneOf){const chosen=s.oneOf.filter(t=>t.properties?.kind?.const===v?.kind);const variants=chosen.length?chosen:s.oneOf;const rs=variants.map(t=>shape(t,v,p));if(rs.filter(x=>!x.length).length!==1){if(chosen.length===1)out.push(...rs[0]);else add("観測種別が無効、またはデータ形式が一致しません")}return out}
 if(Object.hasOwn(s,"const")&&v!==s.const)add("値は "+JSON.stringify(s.const)+" である必要があります");
 if(s.enum&&!s.enum.includes(v))add("許容値: "+s.enum.join(", "));
 if(s.type){const t=s.type;const ok=t==="null"?v===null:t==="array"?Array.isArray(v):t==="object"?v!==null&&typeof v==="object"&&!Array.isArray(v):t==="integer"?Number.isSafeInteger(v):typeof v===t;if(!ok){add("型は "+t+" である必要があります");return out}}
 if(typeof v==="string"){if(s.minLength!==undefined&&v.length<s.minLength)add("文字列が空です");if(s.maxLength!==undefined&&v.length>s.maxLength)add("文字列が長すぎます");if(s.pattern&&!new RegExp(s.pattern).test(v))add("文字列形式が不正です");if(s.format&&!validDate(v,s.format))add("日付・時刻が不正です")}
 if(typeof v==="number"){if(s.minimum!==undefined&&v<s.minimum)add("最小値未満");if(s.maximum!==undefined&&v>s.maximum)add("最大値超過")}
 if(Array.isArray(v)){if(s.minItems!==undefined&&v.length<s.minItems)add("要素数が不足");if(s.uniqueItems&&new Set(v.map(x=>JSON.stringify(x))).size!==v.length)add("配列要素が重複");if(s.items)v.forEach((x,i)=>out.push(...shape(s.items,x,p+"/"+i)))}
 if(v!==null&&typeof v==="object"&&!Array.isArray(v)){for(const k of s.required||[])if(!Object.hasOwn(v,k))out.push({path:p+"/"+esc(k),message:"必須項目がありません"});for(const k of Object.keys(v)){if(s.properties&&Object.hasOwn(s.properties,k))out.push(...shape(s.properties[k],v[k],p+"/"+esc(k)));else if(s.additionalProperties===false)out.push({path:p+"/"+esc(k),message:"未定義の項目"})}}
 return out;
}

function cmp(a,b){if(a===null||a===undefined||b===null||b===undefined)return null;const parts=x=>{const neg=x.startsWith("-");let [i,f=""]=x.replace(/^-/,"").split(".");return {neg,i,f}};const x=parts(a),y=parts(b),n=Math.max(x.f.length,y.f.length);const z=t=>BigInt(t.i+t.f.padEnd(n,"0"))*(t.neg?-1n:1n);return z(x)<z(y)?-1:z(x)>z(y)?1:0}

function stable(v){if(Array.isArray(v))return "["+v.map(stable).join(",")+"]";if(v&&typeof v==="object")return "{"+Object.keys(v).sort().map(k=>JSON.stringify(k)+":"+stable(v[k])).join(",")+"}";return JSON.stringify(v)}

function validate(packet,schema){
 const errors=shape(schema,packet),warnings=[];const warn=(path,message)=>warnings.push({path,message}),err=(path,message)=>errors.push({path,message});if(errors.length)return {errors,warnings,ok:false};
 const groups=["instruments","sources","observations"], ids={};for(const g of groups){ids[g]=new Set();packet[g].forEach((v,i)=>{if(ids[g].has(v.id))err("/"+g+"/"+i+"/id","ID重複");ids[g].add(v.id)})}
 if(!packet.observations.length)warn("/observations","観測がありません");if(packet.dataset_kind==="mixed")warn("/dataset_kind","実データと模擬データの混合。分析・検証前に分離が必要");
 const later=(a,b)=>a&&b&&a.includes("T")&&b.includes("T")&&Date.parse(a)>Date.parse(b);
 const instrumentMap=new Map(packet.instruments.map(i=>[i.id,i]));
 packet.sources.forEach((s,i)=>{if(later(s.captured_at,s.received_at))err("/sources/"+i,"取得時刻が撮影時刻より前");if(s.delay==="unknown")warn("/sources/"+i+"/delay","配信遅延が不明")});
 const seen=new Set(), temporal=new Map();
 packet.observations.forEach((o,i)=>{
 const p="/observations/"+i,d=o.data,dp=p+"/data",mt=o.market_time;
 if(o.instrument_id!==null&&!ids.instruments.has(o.instrument_id))err(p+"/instrument_id","銘柄IDが存在しません");
 for(const k of o.source_ids)if(!ids.sources.has(k))err(p+"/source_ids","情報源IDが存在しません: "+k);
 const ins=instrumentMap.get(o.instrument_id);if(ins&&(!ins.code||!ins.venue||!ins.currency||!ins.quantity_unit))warn(p+"/instrument_id","銘柄・市場・通貨・数量単位の一部が不明");
 if(mt.value===null){warn(p+"/market_time","市場時刻が不明");if(mt.precision!=="unknown")err(p+"/market_time/precision","時刻不明時は unknown");}
 else if(mt.precision==="date"&&mt.value.includes("T")||mt.precision!=="date"&&!mt.value.includes("T")||mt.precision==="unknown")err(p+"/market_time","日時と精度の区分が一致しません");
 if(mt.value&&mt.precision==="minute"&&!/T\d{2}:\d{2}:00(?:Z|[+-]\d{2}:\d{2})$/.test(mt.value))err(p+"/market_time/value","分精度は秒を00にする");
 if(!o.available_at)warn(p+"/available_at","利用可能時刻不明：時点検証には使用不可");
 if(later(mt.value,o.available_at))err(p+"/available_at","利用可能時刻が市場時刻より前");
 if(later(o.available_at,packet.analysis_as_of))warn(p+"/available_at","分析基準時刻より後の情報：当時の分析から除外");
 if(later(mt.value,packet.analysis_as_of))warn(p+"/market_time","分析基準時刻より後の市場情報");
 const key=stable([o.kind,o.instrument_id,mt.value,mt.precision,[...o.source_ids].sort(),d]);if(seen.has(key))warn(p,"同一ソース・時刻・内容の重複観測");seen.add(key);
 if(mt.value&&["quote","order_book"].includes(o.kind)){const k=stable([o.kind,o.instrument_id,mt.value,mt.precision]);const prev=temporal.get(k);if(prev&&prev!==stable(d))warn(p,"同一表示時刻に異なる内容。矛盾または時刻精度・表示範囲の差を確認");temporal.set(k,stable(d))}
 const notes=new Map();for(const [j,n] of o.field_notes.entries()){const np=p+"/field_notes/"+j;if(notes.has(n.path))err(np,"同一項目の読取注記が重複");notes.set(n.path,n);const x=ptr(d,n.path);if(!x.ok)err(np+"/path","データ内の参照先が存在しません");else if(["ambiguous","not_visible","not_provided"].includes(n.status)&&x.value!==null)err(np,"不明・曖昧な値は null にする");if(n.status==="approximate")warn(np,"概算値：精密な計算への採用には確認が必要");if(n.lower!=null&&n.upper!=null&&cmp(n.lower,n.upper)>0)err(np,"概算範囲の上下限が逆");if(x.ok&&typeof x.value==="string"&&/^-?\d+(\.\d+)?$/.test(x.value)&&(n.lower!=null&&cmp(x.value,n.lower)<0||n.upper!=null&&cmp(x.value,n.upper)>0))err(np,"値が記録された概算範囲外")}
 const scan=(v,path)=>{if(v===null&&!notes.has(path))warn(dp+path,"欠測値：理由の注記なし");else if(v&&typeof v==="object")for(const k of Object.keys(v))scan(v[k],path+"/"+esc(k))};scan(d,"");
 const prices=(v,path)=>{for(const k of ["price","last_price","previous_close","open","high","low","close","vwap"]){if(v[k]!=null&&cmp(v[k],"0")<=0)err(path+"/"+k,"価格は正である必要があります")}};
 const ohlc=(v,path)=>{prices(v,path);if(cmp(v.high,v.low)===-1)err(path,"高値が安値未満");for(const k of ["open","close"]){if(cmp(v[k],v.low)===-1||cmp(v[k],v.high)===1)err(path+"/"+k,"価格が高値・安値の範囲外")}};
 if(o.kind==="quote"){if(!Object.keys(d).length)warn(dp,"価格情報が空");ohlc(d,dp);if(later(d.period_start,d.period_end))err(dp,"期間の開始・終了が逆");if((d.volume!=null||d.turnover!=null)&&!d.period_label&&!d.period_start)warn(dp,"出来高・売買代金の集計期間が不明")}
 if(o.kind==="order_book"){for(const [key,confirmed,dir] of [["bids","best_bid_confirmed",-1],["asks","best_ask_confirmed",1]]){const a=d[key];if(d[confirmed]===true&&(!a?.length||a[0].price===null||a[0].quantity===null||a[0].quantity===0))err(dp+"/"+confirmed,"最良気配の確認フラグと先頭水準が矛盾");if(!a)continue;a.forEach((v,j)=>{prices(v,dp+"/"+key+"/"+j);if(j&&v.price!==null&&a[j-1].price!==null){const c=cmp(v.price,a[j-1].price);if(c!==dir&&!(c===0&&d.aggregation!=="price_level"))err(dp+"/"+key+"/"+j+"/price","板の価格順序または価格水準の重複が不正")}})}
 if(d.best_bid_confirmed&&d.best_ask_confirmed&&d.bids?.length&&d.asks?.length&&cmp(d.bids[0].price,d.asks[0].price)>=0)warn(dp,"ロック・交差板：取引段階や時刻を確認。通常板指標への利用は保留");
 if(d.session_phase==="unknown")warn(dp+"/session_phase","取引段階不明");if(d.aggregation!=="price_level")warn(dp+"/aggregation","価格水準集計ではない、または不明")}
 if(o.kind==="trades"||o.kind==="order_events"){const key=o.kind==="trades"?"trades":"events";const seq=new Set();d[key]?.forEach((v,j)=>{prices(v,dp+"/"+key+"/"+j);if(v.sequence_id!==null){if(seq.has(v.sequence_id))warn(dp+"/"+key+"/"+j,"シーケンスID重複");seq.add(v.sequence_id)}})}
 if(o.kind==="bars"){if(d.adjustment==="unknown")warn(dp+"/adjustment","価格調整方法不明");if(!d.interval)warn(dp+"/interval","時間足不明");const starts=new Set();let prev=null;d.bars?.forEach((v,j)=>{const q=dp+"/bars/"+j;ohlc(v,q);if(v.start&&v.end&&((v.start.includes("T")===v.end.includes("T"))&&(v.start.includes("T")?Date.parse(v.start)>=Date.parse(v.end):v.start>=v.end)))err(q,"足の開始は終了より前である必要があります");if(v.start){if(starts.has(v.start))warn(q,"同一開始時刻の足が重複");starts.add(v.start);if(prev&&v.start.includes("T")===prev.includes("T")&&(v.start.includes("T")?Date.parse(v.start)<Date.parse(prev):v.start<prev))warn(q,"足の時系列順序を確認");prev=v.start}if(v.is_complete!==true)warn(q+"/is_complete","未確定または確定状態不明の足")})}
 if(o.kind==="financials")d.metrics?.forEach((v,j)=>{const q=dp+"/metrics/"+j;if(v.period_start&&v.period_end&&v.period_start>v.period_end)err(q,"財務期間が逆");if(!v.announced_at)warn(q+"/announced_at","公表時刻不明：時点検証には使用不可");if(later(v.announced_at,packet.analysis_as_of))warn(q+"/announced_at","分析基準時刻後に公表された情報");if(!v.unit||v.scale===null)warn(q,"財務単位・倍率不明")});
 if(o.kind==="event"&&later(d.published_at,packet.analysis_as_of))warn(dp+"/published_at","分析基準時刻後に公表されたイベント");
 });
 return {errors,warnings,ok:errors.length===0};
}

function correct(packet,obsId,path,newValue){
 const copy=JSON.parse(JSON.stringify(packet));const o=copy.observations.find(x=>x.id===obsId);if(!o||path===""||!ptr(o.data,path).ok)throw Error("訂正対象がありません");
 const parts=path.slice(1).split("/").map(x=>x.replace(/~1/g,"/").replace(/~0/g,"~"));const k=parts.pop();let parent=o.data;for(const part of parts)parent=parent[part];const old=parent[k];if(old!==null&&typeof old==="object"||newValue!==null&&typeof newValue==="object")throw Error("訂正対象は単一の値のみです");
 parent[k]=newValue;const prev=o.field_notes.find(n=>n.path===path);o.field_notes=o.field_notes.filter(n=>n.path!==path);o.field_notes.push({path,status:newValue===null?"not_provided":"user_corrected",raw:JSON.stringify(old),note:"ユーザー訂正"+(prev?"（以前の状態: "+prev.status+"）":"")});return copy;
}
export {validate,correct,ptr};
