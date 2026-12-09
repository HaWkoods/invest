import {readFileSync} from "node:fs";
import {registry as features} from "../docs/app/feature-registry.mjs";
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),"utf8"));
function check(doc,cand,features,cat){
 const assert=(v,m)=>{if(!v)throw Error(m)},ids=new Set(cat.notes.map(n=>n.id)),fm=new Set(features.map(f=>f.id)),cs=new Map(cand.entries.map(c=>[c.knowledge_id,c]));
 assert(doc.specifications.length===cs.size,"coverage");
 assert(new Set(doc.specifications.map(x=>x.knowledge_id)).size===cs.size,"duplicates");
 for(const s of doc.specifications){
  const c=cs.get(s.knowledge_id);assert(c&&ids.has(s.knowledge_id),"id");
  assert(c.claim_kind===s.claim_kind&&c.stage===s.stage&&c.priority===s.priority,"catalog drift");
  assert(JSON.stringify(c.feature_ids)===JSON.stringify(s.feature_candidates)&&s.feature_candidates.every(id=>fm.has(id)),"feature drift");
  assert(JSON.stringify(c.observations)===JSON.stringify(s.required_observations),"observation drift");
  assert(s.common_predicates.every(p=>doc.predicate_contracts[p])&&s.conditions.every(p=>doc.predicate_contracts[p.predicate]),"predicate");
  assert(s.conditions.length&&s.inputs.length&&s.formula&&s.counterexample&&s.outputs.length,"empty spec");
  assert(new Set(s.outputs.map(o=>o.name)).size===s.outputs.length,"duplicate output");
  assert(Object.keys(s.output_guards).every(k=>s.outputs.some(o=>o.name===k)),"guard output");
  assert(s.implementation==="planned"&&s.validation==="not_validated","unverified status");
 }
 return {specifications:doc.specifications.length,predicates:Object.keys(doc.predicate_contracts).length,outputs:doc.specifications.reduce((a,s)=>a+s.outputs.length,0)};
}
console.log(check(read("../docs/app/theory-definitions.json"),read("../docs/app/theory-candidates.json"),features,read("../docs/data/catalog.json")));

function schemaErrors(v,s,path="$"){
 const errors=[],err=m=>errors.push(path+": "+m),type=t=>t==="null"?v===null:t==="object"?v!==null&&typeof v==="object"&&!Array.isArray(v):t==="array"?Array.isArray(v):t==="integer"?Number.isInteger(v):typeof v===t;
 if(s.type&&!(Array.isArray(s.type)?s.type:[s.type]).some(type))return [path+": type"];
 if(Object.hasOwn(s,"const")&&v!==s.const)err("const");if(s.enum&&!s.enum.includes(v))err("enum");
 if(s.not&&schemaErrors(v,s.not,path).length===0)err("not");
 if(typeof v==="string"){if(s.minLength&&v.length<s.minLength)err("minLength");if(s.pattern&&!new RegExp(s.pattern).test(v))err("pattern")}
 if(Array.isArray(v)){if(s.minItems&&v.length<s.minItems)err("minItems");if(s.uniqueItems&&new Set(v.map(x=>JSON.stringify(x))).size!==v.length)err("uniqueItems");if(s.items)v.forEach((x,i)=>errors.push(...schemaErrors(x,s.items,path+"/"+i)))}
 if(type("object")){
  for(const k of s.required??[])if(!Object.hasOwn(v,k))err("required "+k);
  for(const [k,x] of Object.entries(v)){const p=s.properties?.[k];if(p)errors.push(...schemaErrors(x,p,path+"/"+k));else if(s.additionalProperties===false)err("additional "+k);else if(typeof s.additionalProperties==="object")errors.push(...schemaErrors(x,s.additionalProperties,path+"/"+k))}
 }
 for(const x of s.allOf??[])errors.push(...schemaErrors(v,x,path));
 if(s.if){const branch=schemaErrors(v,s.if,path).length===0?s.then:s.else;if(branch)errors.push(...schemaErrors(v,branch,path))}
 return errors;
}
function contracts(d,ds,s,schemaErrors,assert){
 const valid=schemaErrors(d,ds);assert(!valid.length,JSON.stringify(valid.slice(0,5)));
 const fixture={theory_result_version:"0.1",result_id:"synthetic:example",knowledge_id:"T-0038",variant:"range_vwap_comparison",definition_version:"0.1",implementation_version:"synthetic",input_packet_ref:"synthetic:test",instrument_id:"TEST",dataset_kind:"synthetic",mode:"exploratory",analysis_as_of:null,settings:{},source_observation_ids:["obs"],feature_result_ids:["feature"],checks:[{check_id:"fixture-check",predicate:"defined",subject:"fixture",axis:"data",state:"pass",evidence_refs:["feature"],reason:"synthetic shape example only"}],data_status:"pass",model_status:"not_applicable",applicability:"candidate",predictive_validation:"not_applicable",strategy_validation:"not_evaluated",conclusions:[{output_id:"difference",claim_kind:"descriptive",quality:"defined",value:{numerator:"1",denominator:"1"},unit:"JPY/share",scope:"observed_rows",evidence_refs:["feature"],reason:"synthetic example"}],limitations:["synthetic"]};
 const clone=x=>JSON.parse(JSON.stringify(x));let n=1;
 const t=(name,mut,ok)=>{const x=clone(fixture);mut(x);assert((schemaErrors(x,s).length===0)===ok,name);n++};
 t("candidate fixture",()=>{},true);
 t("candidate cannot use unknown data",x=>x.data_status="unknown",false);
 t("candidate cannot use failed model",x=>x.model_status="fail",false);
 t("undetermined cannot give defined value",x=>{x.applicability="undetermined";x.data_status="unknown"},false);
 t("undetermined with null",x=>{x.applicability="undetermined";x.data_status="unknown";x.conclusions[0].quality="undefined";x.conclusions[0].value=null},true);
 t("defined null rejected",x=>x.conclusions[0].value=null,false);
 t("undefined nonnull rejected",x=>x.conclusions[0].quality="undefined",false);
 t("unsupported confidence score rejected",x=>x.confidence=.8,false);
 t("future performance not implied by candidate",x=>{x.predictive_validation="not_evaluated";x.strategy_validation="not_evaluated"},true);
 return n;
}
console.log({limitedContractChecks:contracts(read('../docs/app/theory-definitions.json'),read('../docs/app/theory-definition.schema.json'),read('../docs/app/theory-result.schema.json'),schemaErrors,(v,m)=>{if(!v)throw Error(m)})});
