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
