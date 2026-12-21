import {validate} from '../agent_trial/compare.mjs'
import {program,approve} from '../selection/model.mjs'
import {fingerprint} from '../engine/probe.mjs'
import {tools,explicit} from './fixture.mjs'
import {cases} from './cases.mjs'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const read=name=>JSON.parse(readFileSync(new URL('./evidence/'+name+'.json',import.meta.url)))
const times=new Set()
let baseline,posts=0,calls=0,turns=0
const tally={}
for(const v of ['short','specific','fee']){
 const plan=read(v+'-plan'),doc=read(v+'-questions'),snapshot=read(v+'-snapshot')
 const p=program(snapshot,plan)
 approve(p,doc)
 const named=v==='fee'
 const current={...plan,binding:undefined,server:snapshot.server,protocol:snapshot.protocol,questions:doc.questions}
 baseline??=current
 if(named){
   const allowedTools=baseline.allowedTools.map(explicit).sort()
   const revised=baseline.cases.map(c=>({...c,tool:explicit(c.tool)}))
   assert.deepEqual(current,{...baseline,endpoint:plan.endpoint,allowedTools,cases:revised})
 }else assert.deepEqual(current,baseline)
 for(const [i,{discoveredAt,definitionHash,...raw}] of snapshot.tools.entries()){
   assert.equal(fingerprint(raw),definitionHash)
   assert.deepEqual(raw,tools(v!=='short',named)[i])
 }
 assert.equal(snapshot.tools.length,6)
 assert.equal(plan.cases.length,10)
 cases.forEach(([text,tool,args,path,equals],i)=>{
   const id='P'+String(i+1).padStart(2,'0')
   assert.deepEqual(doc.questions[i],{id,text})
   assert.deepEqual(plan.cases[i],{id,tool:named?explicit(tool):tool,args,expect:[{path,equals}]})
 })
 for(const name of ['pi','workbuddy']){
   const id=v+'-'+name,r=validate(read(id)),log=read(id+'-calls')
   assert.equal(r.client,name)
   assert.equal(r.layout,'original')
   assert.equal(r.planHash,doc.planHash)
   assert.equal(r.questionsHash,fingerprint(doc))
   assert.equal(r.calls,log.length)
   let passed=0
   for(const [i,row] of r.rows.entries()){
     assert.ok(!times.has(row.started))
     times.add(row.started)
     assert.deepEqual(row.sizes,[6])
     assert.equal(row.declared,6)
     tally[row.outcome]=(tally[row.outcome]??0)+1
     if(!row.attempted)continue
     const [,base,args,k,expected]=cases[i]
     const tool=named?explicit(base):base
     assert.equal(row.outcome,'EVIDENCE')
     assert.equal(snapshot.tools[row.proposed[0]-1].name,tool)
     assert.deepEqual(log.shift(),{tool,args,value:{[k]:expected}})
     let offset=0
     for(const value of [].concat(expected)){
       const at=row.answer.indexOf(String(value),offset)
       assert.ok(at>=offset)
       offset=at+String(value).length
     }
     if(v!=='short'&&name==='workbuddy'&&i===1)assert.equal(row.answer,'快递公司给 A7 的结算金额为 1800 克。')
     else if(id==='fee-workbuddy'&&i===4)assert.equal(row.answer,'B2 的快递费已补交 0 元。')
     else passed++
   }
   posts+=r.posts;calls+=r.calls;turns+=r.usage.requests
   console.log(id,r.evidence,passed)
 }
}
assert.deepEqual([times.size,posts,calls,turns,tally],[60,260,40,100,{EVIDENCE:40,NO_CALL:15,WRONG_TOOL:5}])
console.log({posts,calls,turns,tally})
