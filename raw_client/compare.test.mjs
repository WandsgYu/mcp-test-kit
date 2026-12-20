import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {compare,markdown} from './compare.mjs'

const sample=name=>readFileSync(new URL('./evidence/'+name+'.jsonl',import.meta.url),'utf8').trim().split('\n').map(JSON.parse)
const normal=sample('normal'),faulty=sample('faulty')
const alter=(rows,fn)=>{const x=structuredClone(rows);fn(x[1]);return x}
const cli=(...args)=>spawnSync(process.execPath,['cli.mjs','compare',...args],{cwd:import.meta.dirname,encoding:'utf8'})

test('fresh real sessions pair in either order, preserve distinct failure channels',()=>{
  const r=compare(normal)
  assert.deepEqual(compare([...normal].reverse()),r)
  assert.deepEqual(r.summary,{total:3,bothPassed:2,visibilityDifferences:1,bothHidden:0,serverFailures:0,clientFailures:0,formatIssues:0})
  assert.deepEqual(r.cases[2].signals,['VISIBILITY_DIFF'])
  assert.match(markdown(r),/工具不可见/)
  assert.match(markdown(r,'en'),/Tool hidden/)
  const f=compare(faulty)
  assert.equal(f.summary.serverFailures,3)
  assert.equal(f.summary.formatIssues,1)
  assert.ok(f.cases[1].signals.includes('CLIENT_DIFF'))
  assert.equal(f.cases[1].workbuddy.client.code,'CLIENT_FORMAT')
})

test('reject mismatched or incomplete evidence',()=>{
  for(const [change,code] of [
    [x=>delete x.planHash,'BINDING_REQUIRED'],[x=>x.planHash='0'.repeat(64),'PLAN_MISMATCH'],
    [x=>x.protocol='2025-03-26','PROTOCOL_MISMATCH'],[x=>x.client='pi','DISTINCT_CLIENTS'],
    [x=>x.completed=false,'INCOMPLETE'],[x=>x.scans[1].tools++,'INVALID_REPORT'],
    [x=>x.results[0].visible=false,'INVALID_REPORT'],[x=>x.requests++,'INVALID_REPORT'],
    [x=>x.results[0].server.failed=[1],'INVALID_REPORT'],[x=>x.results[2].client={code:'OK',failed:[]},'INVALID_REPORT'],
    [x=>x.results[1].case=3,'INVALID_REPORT'],[x=>x.ok=true,'INVALID_REPORT'],[x=>x.clientPages=9,'INVALID_REPORT']
  ])assert.throws(()=>compare(alter(normal,change)),{code})
  assert.throws(()=>compare([normal[0]]),{code:'PAIR_REQUIRED'})
  assert.throws(()=>compare([normal[0],faulty[1]]),{code:'PLAN_MISMATCH'})
})

test('allowlisted output only, frozen renderer rejects pasted objects',()=>{
  const secret='SECRET_UNTRUSTED|<img src=x>'
  const r=compare(alter(normal,x=>{x.url=secret;x.results[1].args=secret;x.results[1].client.message=secret}))
  assert.ok(!(JSON.stringify(r)+markdown(r)+markdown(r,'en')).includes('SECRET_UNTRUSTED'))
  assert.throws(()=>{r.clients[0].version=secret})
  assert.throws(()=>markdown(structuredClone(r)),{code:'COMPARE_FIRST'})
  assert.throws(()=>markdown(r,secret),{code:'LANGUAGE'})
  for(const key of ['version','node','startedAt','protocol','planHash'])assert.throws(()=>compare(alter(normal,x=>x[key]=secret)))
  assert.throws(()=>compare(alter(normal,x=>x.results[1].client.code=secret)))
})

test('single client return path mismatch does not mark the server failed',()=>{
  const r=compare(alter(normal,x=>{
    const row=x.results[0]
    row.code='ASSERTION'
    row.client={code:'ASSERTION',failed:[2]}
  }))
  assert.equal(r.summary.serverFailures,0)
  assert.equal(r.summary.clientFailures,1)
  assert.ok(r.cases[0].signals.includes('RETURN_PATH'))
})

test('CLI handles pair JSONL, individual JSON, all-pass and invalid files',t=>{
  const fixture=cli('evidence/normal.jsonl','--lang','en')
  assert.equal(fixture.status,1)
  assert.equal(fixture.stdout,markdown(compare(normal),'en'))
  const dir=mkdtempSync(join(import.meta.dirname,'.compare-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const a=join(dir,'a.json'),b=join(dir,'b.json')
  writeFileSync(a,JSON.stringify(normal[0],null,2))
  writeFileSync(b,JSON.stringify({...normal[0],client:'workbuddy',version:'2.191.3'}))
  const pass=cli(b,a,'--json')
  assert.equal(pass.status,0)
  assert.equal(JSON.parse(pass.stdout).summary.bothPassed,3)
  writeFileSync(b,'{"token":"PRIVATE"}')
  const bad=cli(a,b)
  assert.equal(bad.status,2)
  assert.doesNotMatch(bad.stderr+bad.stdout,/PRIVATE|token/)
})

test('browser module uses no imports or Node globals',async()=>{
  const body=readFileSync(new URL('./compare.mjs',import.meta.url),'utf8')
  assert.doesNotMatch(body,/\b(?:Buffer|process|require)\b/)
  const copy=await import('data:text/javascript;base64,'+Buffer.from(body).toString('base64'))
  assert.deepEqual(copy.compare(normal),compare(normal))
})
