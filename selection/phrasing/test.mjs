import {test} from 'node:test'
import assert from 'node:assert/strict'
import {fingerprint} from '../../engine/probe.mjs'
import {experiment,load} from './experiment.mjs'
// Historical model decisions stay bound to the original inputs.
const archive=load('historical-digests.json')
const seen=new Set()
for(const [name,count,fail] of [['base',24,'short'],['single',24,'unit'],['history',24],['extra-base',12,'brief'],['extra-history',12]]){
 test('Qwen routing evidence '+name,()=>{
  const {setup,sheets}=experiment(name.replace('extra-',''),name.startsWith('extra-'))
  assert.equal(sheets.length*3,count)
  for(const [label,doc] of sheets){
   const r=load(name+'/'+label+'.json')
   assert.deepEqual([r.questionHash,r.catalogHash,r.planHash],archive[name+'/'+label+'.json'])
   assert.equal(doc.planHash,setup.template.planHash)
   assert.equal(doc.catalogHash,fingerprint([setup.definitions,[4,4]]))
   assert.equal(doc.questions.length,3)
   assert.ok(doc.questions.every(q=>q.text.trim()))
   assert(!seen.has(r.runId));seen.add(r.runId)
   assert.equal(r.mcpCalls,0)
   assert.equal(r.providerUsage.requests,3)
   assert.equal(r.passed,label===fail?2:3)
   assert.equal(r.rows.length,3)
   for(const [i,row] of r.rows.entries()){
    assert.equal(row.actualModel,'mlx-community/Qwen3-1.7B-4bit')
    assert.equal(row.expected,['T001','T002','T008'][i])
    const wrong=label===fail&&i===2
    assert.equal(row.status,wrong?'WRONG_TOOL':'PASS')
    assert.deepEqual(row.selected,[wrong?'T001':row.expected])
   }
  }
 })
}
