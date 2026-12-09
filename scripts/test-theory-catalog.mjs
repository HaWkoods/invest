import {readFileSync} from "node:fs";
import {registry as features} from "../docs/app/feature-registry.mjs";
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),"utf8"));
function check(cat,features,registry){
 const ids=new Map(cat.notes.map(n=>[n.id,n])),fm=new Map(features.map(n=>[n.id,n]));
 const assert=(v,m)=>{if(!v)throw Error(m)};
 assert(ids.size===cat.notes.length,"duplicate knowledge");const chapters=new Map(cat.chapters.map(c=>[c.id,new Set(c.sections.map(s=>s.id))]));
 const active=new Set(),done=new Set();
 function visit(id){assert(ids.has(id),"missing "+id);assert(!active.has(id),"cycle "+id);if(done.has(id))return;active.add(id);for(const p of ids.get(id).prerequisites)visit(p);active.delete(id);done.add(id)}
 for(const n of cat.notes){assert(n.id[0]===n.type&&chapters.get(n.chapter)?.has(n.section),n.id);for(const r of n.relations)assert(ids.has(r.target),"broken relation");visit(n.id)}
 assert(new Set(registry.entries.map(r=>r.knowledge_id)).size===registry.entries.length,"duplicate candidate");
 for(const r of registry.entries){
  assert(ids.has(r.knowledge_id)&&["T","A"].includes(ids.get(r.knowledge_id).type),r.knowledge_id);
  assert(["3.2","3.3","3.4","3.5","3.6","3.7","4","5","6"].includes(r.stage)&&["P1","P2","P3"].includes(r.priority),"stage/priority");
  assert(r.feature_ids.every(id=>fm.has(id)),"feature reference "+r.knowledge_id);
  assert(r.observations.every(k=>["trades","order_book","order_events","bars","quote"].includes(k)),"observation kind");
  assert(r.additional_requirements.length&&r.output&&r.limit&&r.implementation==="planned"&&r.validation==="not_validated","candidate status");
 }
 return {notes:ids.size,candidates:registry.entries.length,priorities:Object.fromEntries(["P1","P2","P3"].map(p=>[p,registry.entries.filter(r=>r.priority===p).length])),implementedFeatures:features.filter(f=>f.status==="implemented").length};
}
console.log(check(read("../docs/data/catalog.json"),features,read("../docs/app/theory-candidates.json")));
