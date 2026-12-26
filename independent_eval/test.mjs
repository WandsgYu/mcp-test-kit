import test from 'node:test'
import assert from 'node:assert/strict'
import {audit} from './sdk.mjs'
import {verify,equivalent} from './verify.mjs'

test('official Client over stdio and Streamable HTTP, normal and faulty, plus older handshake forms',async()=>{
  const live=await audit()
  verify(live)
  const changed=structuredClone(live)
  const target=changed.runs.find(r=>r.mode==='faulty').calls.find(c=>c.phase==='C02')
  target.sdk='REJECTED'
  assert.throws(()=>verify(changed))
  assert.ok(!equivalent(live,changed))
})
test('three fresh local rounds agree after excluding durations',async()=>{
  let previous
  for(let i=1;i<=3;i++){
    const report=await audit()
    verify(report)
    if(previous){
      assert.notEqual(report.startedAt,previous.startedAt)
      assert.ok(equivalent(report,previous))
    }
    previous=report
  }
})
