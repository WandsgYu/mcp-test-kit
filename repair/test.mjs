import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {fingerprint} from '../engine/probe.mjs'
import {brief} from '../web/business/brief.mjs'

const file=f=>join(import.meta.dirname,'../repair_lab/evidence',f)
const data=f=>JSON.parse(readFileSync(file(f+'.json')))
const build=(report=data('before'),plan=data('plan'),args={})=>brief(plan,report,fingerprint,args)
test('private task template and explicit examples use the same six records',async()=>{
  const plain=await build()
  assert.doesNotMatch(plain,/127\.0|2026-12|10\.75|"CU"|arguments|through/)
  assert.match(plain,/observedType/)
  const full=await build(undefined,undefined,{examples:true})
  assert.equal(full,readFileSync(file('brief.md'),'utf8'))
  assert.doesNotMatch(full,/127\.0|"AL"|Invalid arguments/)
  assert.equal(full.match(/"arguments"/g).length,6)
})
test('no unrelated report or false success accepted',async()=>{
  for(const change of [r=>r.complete=false,r=>r.calls++,r=>r.results[0].tool='another',r=>r.results[1].id='another',
    r=>r.preflight[0].code='CHANGED',r=>r.preflight[0].observedHash='a'.repeat(64),r=>r.results[2].step=3,
    r=>r.results[0].assertions[0].index=1,r=>r.results[0].assertions[0].ok=true,r=>r.results[0].assertions[0].path='wrong']){
    const r=data('before')
    change(r)
    await assert.rejects(build(r))
  }
  await assert.rejects(build(data('after')),/CLEAN/)
  const p=data('plan')
  p.cases[0].args.sku='another'
  await assert.rejects(build(undefined,p))
})
test('fenced data survives triple backticks and markup in an explicit example',async()=>{
  const p=data('plan'),r=data('before')
  p.cases[0].args.sku='\n\x60\x60\x60\n<img src=x>\u202e'
  r.planHash=fingerprint(p)
  r.results[0].assertions[0].observedType='unexpected-user-text'
  const text=await build(r,p,{examples:true,en:true})
  assert.doesNotMatch(text,/unexpected-user-text|<img|\u202e/)
  assert.equal(text.match(/\x60\x60\x60/g).length,12)
  assert.equal(JSON.parse(text.split('\x60\x60\x60')[1].slice(4)).arguments.sku,p.cases[0].args.sku)
})
test('offline CLI publishes one file and never overwrites it',t=>{
  const dir=mkdtempSync(join(tmpdir(),'mcp-brief-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const out=join(dir,'share.md')
  const invoke=()=>spawnSync(process.execPath,[join(import.meta.dirname,'../mcptest.mjs'),'repair','--report',file('before.json'),'--config',file('plan.json'),'--examples','--out',out])
  assert.equal(invoke().status,0)
  assert.equal(invoke().status,2)
  assert.deepEqual(readFileSync(out),readFileSync(file('brief.md')))
})
