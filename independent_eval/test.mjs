import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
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
test('three saved independent rounds agree after excluding durations',async()=>{
  let previous
  for(let i=1;i<=3;i++){
    const report=JSON.parse(await readFile(new URL('./example/round-'+i+'.json',import.meta.url)))
    verify(report)
    if(previous){
      assert.notEqual(report.startedAt,previous.startedAt)
      assert.ok(equivalent(report,previous))
    }
    previous=report
  }
})
