import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fingerprint} from '../engine/probe.mjs'
import {review} from './bridge.mjs'
import {example} from './fixture.mjs'
const read=f=>readFileSync(new URL(f,import.meta.url),'utf8').trim()
const records=f=>read(f+'.jsonl').split('\n').map(JSON.parse)
const modes=['paged','flat']
function validate(row){
  const missing=row.client==='workbuddy'&&row.layout==='paged'
  const count=missing?2:3
  assert.equal(row.version,row.client==='workbuddy'?'2.191.3':'1.10.0')
  assert.deepEqual(row.visible,[true,true,!missing])
  assert.deepEqual(row.received,Array(count).fill('OK'))
  assert.deepEqual(row.source,Array(count+1).fill(2))
  assert.deepEqual(row.offered,row.layout==='paged'?[2,1]:[3])
  assert.deepEqual(row.pages,row.client==='pi'&&row.layout==='paged'?[1,2]:[1])
  assert.equal(row.refusals,0)
  assert.equal(row.finished,true)
  assert.equal(row.posts,count===2?10:13)
  assert.deepEqual(row.cases,['PASS','PASS',missing?'UNUSED':'PASS'])
}
for(const file of ['mac','hosted']){
  const rows=records(file)
  const systems=file==='mac'?['darwin']:['darwin','linux','win32']
  assert.equal(rows.length,systems.length*8)
  for(const os of systems)for(const client of ['workbuddy','pi'])for(const layout of modes)for(const delivery of ['checks','values']){
    const found=rows.filter(r=>r.hosted===(file==='hosted')&&r.os===os&&r.client===client&&r.layout===layout&&r.delivery===delivery)
    assert.equal(found.length,1)
    validate(found[0])
  }
}
const source=example()
const direct=records('example/observations')
assert.equal(direct.length,2)
for(const [i,layout] of modes.entries()){
  const r=JSON.parse(read('example/'+layout+'.json'))
  const a=direct[i]
  assert.equal(a.layout,layout)
  assert.equal(a.client,'workbuddy')
  validate(a)
  const {approval,...scope}=review(source,{endpoint:source.endpoint,pages:2,layout,delivery:'checks'})
  assert.equal(approval,fingerprint(scope))
  // Compare archived approvals with the original plan fingerprint (06d10f1).
  scope.planHash='126b8635246accd0395dfd39ae25f04a266c2d31e0a23ca491c1e38753f58d69'
  assert.equal(r.approval,fingerprint(scope))
  for(const key of Object.keys(scope))assert.equal(r[key],scope[key])
  assert.equal(r.durationMs,a.ms)
  assert.equal(r.requests,a.posts)
  assert.deepEqual(r.results.map(x=>x.code),a.cases)
  assert.equal(r.passed,i+2)
}
console.log('Page bridge · 24 hosted + 8 local fixture sessions · 2 local CLI sessions against the public demo')
