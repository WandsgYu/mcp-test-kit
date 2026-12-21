import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {review} from '../answer_review/review.mjs'
import {program,approve} from '../selection/model.mjs'
import {fingerprint} from '../engine/probe.mjs'
import {batch,cases,rubric} from './holdout.mjs'
import {tools,explicit} from './fixture.mjs'

const read=path=>JSON.parse(readFileSync(new URL(path,import.meta.url)))
const data=key=>read('./evidence/holdout-'+key+'.json')
const questions=data('questions'),snapshot=data('snapshot'),plan=data('plan')
const frozen=data('rules')
const original=read('../answer_review/parcel.rules.json')
assert.deepEqual(frozen,rubric(original,fingerprint(questions)))
approve(program(snapshot,plan),questions)
assert.deepEqual(snapshot.tools.map(({definitionHash,discoveredAt,...tool})=>{
 assert.equal(definitionHash,fingerprint(tool))
 return tool
}),tools(true,true,batch))
cases.forEach(([text,tool,args,path,equals],i)=>{
 const id='P'+String(i+1).padStart(2,'0')
 assert.deepEqual(questions.questions[i],{id,text})
 assert.deepEqual(plan.cases[i],{id,tool:explicit(tool),args,expect:[{path,equals}]})
})
const replay=structuredClone(frozen)
replay.basis='replay'
replay.rules[3].require[0].push('未支付')
replay.rules[5].require[0].push('已支付')
replay.rules[5].forbid.push('未支付')
for(const client of ['pi','workbuddy']){
 const raw=data(client)
 const log=data(client+'-calls')
 assert.equal(raw.client,client)
 for(const [i,r] of raw.rows.entries()){
   if(!r.attempted)continue
   const c=plan.cases[i]
   assert.equal(r.outcome,'EVIDENCE')
   assert.equal(snapshot.tools[r.proposed[0]-1].name,c.tool)
   assert.deepEqual(log.shift(),{tool:c.tool,args:c.args,value:{[c.expect[0].path]:c.expect[0].equals}})
 }
 assert.equal(log.length,0)
 const first=await review(raw,questions,frozen),after=await review(raw,questions,replay)
 assert.deepEqual(first.rows.filter(x=>x.status==='FAIL').map(x=>x.case),[4,6])
 assert.deepEqual(first.rows.filter(x=>x.status==='NO_EVIDENCE').map(x=>x.case),client==='pi'?[2,9]:[])
 assert.equal(after.summary.passed,client==='pi'?8:10)
 console.log(client,{before:first.summary.passed,replay:after.summary.passed,calls:raw.calls,posts:raw.posts,turns:raw.usage.requests})
}
