import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile,mkdtemp,rm,stat } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { summarize } from './model.mjs'
import { markdown } from './render.mjs'

const demo=await Promise.all(['normal','faulty','restored'].map(async name=>JSON.parse(await readFile(new URL('../web/retest/'+name+'.json',import.meta.url)))))
function sample(status,i) {
  return {format:'mcp-business/1',planHash:'b'.repeat(64),runId:'aaaa1111-1234-5678-9abc-'+String(i+1).padStart(12,'0'),
    startedAt:new Date(Date.UTC(2026,0,1,0,i)).toISOString(),complete:['PASS','FAIL'].includes(status),protocol:'2025-11-25',
    results:[{id:'sensitiveIdentifier',tool:'privateTool',ms:i+1,status,definitionHash:'a'.repeat(64),code:status==='FAIL'?'ASSERTION':'OK'}]}
}
const observations=timeline=>[...timeline].map((x,i)=>sample(({p:'PASS',f:'FAIL',e:'ERROR',b:'BLOCKED'})[x],i))
const single=timeline=>summarize(observations(timeline)).groups[0].cases[0]

test('actual three-run public sample reproduces 5 recoveries and separates censored latency',()=>{
  const report=summarize(demo.toReversed())
  const p=report.groups[0]
  assert.equal(p.totals.recoveredNow,5)
  assert.equal(p.totals.intermittent,0)
  assert.equal(p.versions.length,2)
  assert.deepEqual(p.versions[0].runs,['R01','R03'])
  assert.equal(p.versions[1].latencyMs.n,9)
  assert.equal(p.versions[1].latencyMs.timeouts,1)
  assert.equal(p.versions[1].latencyMs.p95,null)
  assert.equal(p.cases[3].firstRegression,'R02')
  assert.equal(p.cases[3].latencyMs.n,2)
  assert.equal(p.cases[3].state,'RECOVERED')
  assert.equal(p.cases[3].byVersion[0].state,'PASS_WITHOUT_BASELINE')
  assert.deepEqual(p.cases[6].history.map(x=>x.definition),['D01','D02','D01'])
  assert.match(markdown(report),/恢复 5 项/)
})
test('adjacent transitions, streaks, recurrence and recovery use explicit data windows',()=>{
  assert.equal(single('ppf').state,'FIRST_REGRESSION')
  assert.equal(single('pff').state,'PERSISTENT_FAILURE')
  assert.equal(single('pfff').consecutiveFailures,3)
  assert.equal(single('pfp').state,'RECOVERED')
  assert.equal(single('pfp').intermittent,false)
  assert.equal(single('pfpf').state,'RECURRENT_FAILURE')
  assert.equal(single('pfpf').intermittent,true)
  assert.equal(single('f').state,'FAIL_WITHOUT_BASELINE')
  assert.equal(single('p').state,'PASS_WITHOUT_BASELINE')
  assert.equal(single('fpffp').intermittent,true)
  assert.deepEqual(single('ppffppff').regressions,['R03','R07'])
})
test('errors and blocked cases interrupt adjacency and cannot be timed as zero',()=>{
  const c=single('fpbef')
  assert.equal(c.state,'FAIL_WITHOUT_BASELINE')
  assert.equal(c.intermittent,false)
  assert.equal(c.latencyMs.n,3)
  assert.equal(single('ppe').state,'UNAVAILABLE')
  const blocked=sample('BLOCKED',0)
  delete blocked.protocol
  delete blocked.results[0].definitionHash
  const p=summarize([blocked]).groups[0]
  assert.equal(p.versions.length,0)
  assert.equal(p.history[0].version,null)
  assert.equal(p.cases[0].latencyMs.median,null)
  assert.equal(p.totals.unavailableNow,1)
})
test('a change in protocol or tool definition interrupts the intermittent flag',()=>{
  for(const kind of ['protocol','hash']) {
    const runs=observations('pfpf')
    if(kind==='protocol') runs[2].protocol='2025-03-26'
    else runs[2].results[0].definitionHash='c'.repeat(64)
    const group=summarize(runs).groups[0]
    assert.equal(group.cases[0].intermittent,false)
    assert.equal(group.versions.length,2)
  }
})
test('groups use exact plan hashes and no cross-plan transitions',()=>{
  const [a,b]=observations('pf')
  b.planHash='c'.repeat(64)
  const report=summarize([b,a,a])
  assert.equal(report.groups.length,2)
  assert.equal(report.duplicates,1)
  assert.equal(report.groups[1].cases[0].firstRegression,null)
})
test('nearest rank appears at 20 observed responses, median at any nonempty size',()=>{
  assert.equal(single('p'.repeat(19)).latencyMs.p95,null)
  assert.deepEqual(single('p'.repeat(20)).latencyMs,{n:20,timeouts:0,min:1,median:10.5,p95:19,max:20})
})
test('invalid case identity, collisions and malformed numbers are rejected',()=>{
  const [a,b]=observations('pf')
  assert.throws(()=>summarize([a,{...b,runId:a.runId}]),/CONFLICTING_RUN_ID/)
  assert.throws(()=>summarize([a,{...b,startedAt:a.startedAt}]),/AMBIGUOUS_ORDER/)
  assert.throws(()=>summarize([a,{...b,results:[{...b.results[0],tool:'renamed'}]}]),/CASE_SET_CHANGED/)
  for (const edits of [{status:'UNKNOWN'},{ms:-1},{ms:Infinity},{definitionHash:'bad'}]) {
    assert.throws(()=>summarize([{...a,results:[{...a.results[0],...edits}]}]))
  }
})
test('reports omit original ID strings, codes, details, annotations, business values and arbitrary URLs',()=>{
  const a=sample('FAIL',0)
  const payload='sensitivePayloadABC'
  const url='https://private.example.invalid/mcp?token=unavailable'
  Object.assign(a,{endpoint:url,warnings:[payload],auth:payload,steps:[{message:payload}]})
  Object.assign(a.results[0],{args:{password:payload},assertions:[{path:payload}],code:payload,actual:92813476})
  const report=summarize([a])
  const raw=markdown(report)+JSON.stringify(report)
  for (const x of [a.runId,a.planHash,payload,url,'privateTool','sensitiveIdentifier','92813476']) assert.ok(!raw.includes(x))
})
test('CLI writes new private output, leaves existing files intact and emits no input paths on failures',async t=>{
  const cwd=fileURLToPath(new URL('./',import.meta.url))
  const dir=await mkdtemp(join(cwd,'tmp-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const path=join(dir,'results')
  const cli=(...args)=>spawnSync(process.execPath,['cli.mjs','--out',path,...args],{cwd,encoding:'utf8'})
  assert.equal(cli('--demo').status,0)
  assert.deepEqual(JSON.parse(await readFile(join(path,'trend.json'))),summarize(demo))
  assert.equal(await readFile(join(path,'trend.md'),'utf8'),markdown(summarize(demo)))
  if(process.platform!=='win32') assert.equal((await stat(join(path,'trend.md'))).mode&0o777,0o600)
  assert.equal(cli('--demo').status,2)
  const bad=cli('secret_input_example.json')
  assert.equal(bad.status,2)
  assert.doesNotMatch(bad.stderr,/secret_input/)
})
