import {fromRationalValue} from "./arithmetic.mjs";
function validateDerived(record,schema){
 const errors=[];
 function check(v,s,path,out){
  const err=m=>out.push({path,message:m});
  if(s.$ref){const k=s.$ref.split("/").at(-1);if(!schema.$defs[k])err("UNKNOWN_REF");else check(v,schema.$defs[k],path,out);return}
  if(s.anyOf&&!s.anyOf.some(x=>{const a=[];check(v,x,path,a);return !a.length})){err("ANY_OF");return}
  if(s.not){const a=[];check(v,s.not,path,a);if(!a.length)err("NOT")}
  if(Object.hasOwn(s,"const")&&v!==s.const)err("CONST");
  if(s.enum&&!s.enum.includes(v))err("ENUM");
  const types=Array.isArray(s.type)?s.type:[s.type];
  const matches=t=>t==="null"?v===null:t==="array"?Array.isArray(v):t==="object"?v!==null&&typeof v==="object"&&!Array.isArray(v):t==="integer"?Number.isSafeInteger(v):typeof v===t;
  if(s.type&&!types.some(matches)){err("TYPE");return}
  if(typeof v==="string"){
   if(s.minLength!==undefined&&v.length<s.minLength)err("MIN_LENGTH");
   if(s.pattern&&!new RegExp(s.pattern).test(v))err("PATTERN");
   if(s.format==="date-time"&&(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(v)||!Number.isFinite(Date.parse(v))))err("DATETIME");
  }
  if(typeof v==="number"){if(!Number.isFinite(v))err("NONFINITE");if(s.minimum!==undefined&&v<s.minimum)err("MINIMUM");if(s.maximum!==undefined&&v>s.maximum)err("MAXIMUM")}
  if(Array.isArray(v)){
   if(s.minItems!==undefined&&v.length<s.minItems)err("MIN_ITEMS");
   if(s.uniqueItems&&new Set(v.map(x=>JSON.stringify(x))).size!==v.length)err("UNIQUE_ITEMS");
   if(s.items)v.forEach((x,i)=>check(x,s.items,path+"/"+i,out));
  }
  if(v&&typeof v==="object"&&!Array.isArray(v)){
   for(const k of s.required||[])if(!Object.hasOwn(v,k))err("MISSING:"+k);
   for(const k of Object.keys(v)){if(s.properties&&Object.hasOwn(s.properties,k))check(v[k],s.properties[k],path+"/"+k,out);else if(s.additionalProperties===false)err("ADDITIONAL:"+k)}
  }
  for(const x of s.allOf||[])check(v,x,path,out);
  if(s.if){const a=[];check(v,s.if,path,a);const branch=a.length?s.else:s.then;if(branch)check(v,branch,path,out)}
 }
 check(record,schema,"",errors);
 if(errors.length)return {ok:false,errors};
 // Check rational canonicality and exact displayed rounding recursively.
 function inspect(v,path){
  if(!v||typeof v!=="object")return;
  if(Object.hasOwn(v,"numerator")&&Object.hasOwn(v,"denominator")){
   try{fromRationalValue(v)}catch(e){errors.push({path,message:"INCONSISTENT_RATIONAL"})}
  }
  if(Array.isArray(v))v.forEach((x,i)=>inspect(x,path+"/"+i));else for(const k of Object.keys(v))inspect(v[k],path+"/"+k);
 }
 inspect(record.value,"/value");
 if(record.period_start&&record.period_end&&Date.parse(record.period_start)>=Date.parse(record.period_end))errors.push({path:"/period_end",message:"INVALID_PERIOD"});
 if(record.value?.kind==="bar_series"){
  const a=record.value.aggregation;
  const indices=[...a.bars.flatMap(b=>b.row_indices),...a.boundary_events.flatMap(b=>b.row_indices),...a.unassigned_rows.map(r=>r.row_index)];
  if(indices.length!==a.source_row_count||a.accounted_row_count!==a.source_row_count||new Set(indices).size!==indices.length||indices.some(i=>i>=a.source_row_count))errors.push({path:"/value/aggregation",message:"ROW_ACCOUNTING"});
  for(const x of [...a.bars,...a.boundary_events])if(x.observed_row_count!==x.row_indices.length)errors.push({path:"/value/aggregation",message:"ROW_COUNT"});
  if(a.instrument_id!==record.instrument_id||a.input_packet_ref!==record.input_packet_ref||a.dataset_kind!==record.dataset_kind)errors.push({path:"/value/aggregation",message:"PROVENANCE_MISMATCH"});
 }
 if(["scalar_series","structured_series"].includes(record.value?.kind))for(const [i,p] of record.value.points.entries()){
  const path="/value/points/"+i;
  if(Date.parse(p.start)>=Date.parse(p.end))errors.push({path,message:"INVALID_PERIOD"});
  if(Object.hasOwn(p,"row_ranges")){
   if(p.row_indices.length||p.row_ranges.some((r,j)=>r.length!==2||!r.every(Number.isSafeInteger)||r[0]<0||r[0]>=r[1]||j>0&&p.row_ranges[j-1][1]>=r[0]))errors.push({path,message:"INVALID_ROW_RANGES"});
  }
 }
 return {ok:!errors.length,errors};
}
export {validateDerived};
