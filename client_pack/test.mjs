import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,writeFileSync,rmSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {compare} from '../raw_client/compare.mjs'
import {validate} from '../universal/plan.mjs'
import {pack,inspect,report,markdown} from './pack.mjs'
import {main} from './cli.mjs'

const file=name=>join(import.meta.dirname,'../raw_client/evidence/'+name+'.jsonl')
const pair=name=>readFileSync(file(name),'utf8').trim().split('\n').map(line=>JSON.parse(line))
const original=()=>JSON.parse(readFileSync(new URL('../monitor/example/plan.json',import.meta.url)))
// Only for negative and correlation tests. No modified evidence is exported or published.
function simulated(name,plan,day){
  return pair(name).map(r=>({...r,planHash:validate(plan),protocol:plan.binding.protocol,
    startedAt:new Date(Date.parse(r.startedAt)+day*86400000).toISOString()}))
}
function resign(input){
  const {checksum,...payload}=input
  input.checksum=createHash('sha256').update(JSON.stringify(payload)).digest('hex')
  return input
}
function scratch(t){
  const root=mkdtempSync(join(import.meta.dirname,'synthetic-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  return name=>join(root,name)
}

test('real paired evidence is reconstructed through raw_client.compare',()=>{
  for(const name of ['normal','faulty']){
    const input=pair(name)
    const expected=compare(input)
    const file=pack([input.reverse()])
    const r=inspect(file)
    assert.equal(r.kind,'BASELINE')
    assert.deepEqual(r.diagnoses[0].summary,expected.summary)
    assert.deepEqual(r.diagnoses[0].cases.map(c=>c.signals),expected.cases.map(c=>c.signals))
    assert.notEqual(file.rounds[0].planRef,pack([input]).rounds[0].planRef)
    assert.match(report(file),/工具不可见/)
    assert.ok(!markdown(file).includes(input[0].planHash))
    for(const text of [input[0].startedAt,input[1].startedAt,'callMs','durationMs','startedAt'])assert.ok(!markdown(file).includes(text))
  }
})

test('discard unexpected raw fields and never forward service data',()=>{
  const p=original()
  p.endpoint='https://private.example.org/fixture'
  p.cases[0].id='customer_case'
  p.cases[0].args={account:'private-term'}
  p.cases[0].expect[0].equals='private-check'
  const a=simulated('normal',p,1)
  a[0].token='private-token'
  a[0].results[0].server.content='private-value'
  a[0].scans[0].address='private-host'
  const share=pack([a],[p])
  assert.doesNotMatch(markdown(share),/private|customer_case|get_price|days|inventory|元\/吨|https:|fixture/)
  for(const text of [validate(p),p.binding.identityHash,p.binding.namesHash,p.binding.definitionsHash])assert.ok(!markdown(share).includes(text))
})

test('same plan, later run and a changed runtime are distinguishable',()=>{
  const p=original(),a=simulated('faulty',p,0),b=simulated('normal',p,1)
  b[1].version='2.191.4'
  const result=inspect(pack([a,b]))
  assert.equal(result.kind,'SAME_PLAN')
  assert.deepEqual(result.environments,['workbuddy'])
  assert.equal(result.deltas[0].pi,'NOW_PASSING')
  assert.equal(result.deltas[2].workbuddy,'SAME')
  assert.throws(()=>pack([a,a]),/ORDER/)
  assert.throws(()=>pack([b,a]),/ORDER/)
})

test('catalog adjustment requires both complete original plans and distinct binding assessment',()=>{
  const p=original(),q=original()
  q.binding.definitionsHash='b'.repeat(64)
  const a=simulated('faulty',p,0),b=simulated('normal',q,1)
  assert.throws(()=>pack([a,b]),/NEED_BOTH_PLANS/)
  assert.throws(()=>pack([a,b],[q,p]),/LOCAL_PLAN_MISMATCH/)
  const f=pack([a,b],[p,q])
  assert.equal(inspect(f).kind,'REBOUND_TASK')
  assert.deepEqual(inspect(f).changes,['definitionsHash'])
  assert.match(report(f),/两份计划/)
  f.rounds[1].planRef=f.rounds[0].planRef
  assert.throws(()=>inspect(resign(f)),/BINDING_CONFLICT/)
})

test('a modified task or endpoint must start a new baseline',()=>{
  for(const change of [p=>p.endpoint='https://example.org/mcp',p=>p.cases[0].id='different',
    p=>p.cases.reverse(),p=>p.cases[2].args.days++,p=>p.cases[1].expect[0].equals++,p=>p.timeoutMs++]){
    const p=original(),q=original()
    change(q)
    const pairs=[simulated('normal',p,0),simulated('normal',q,1)]
    assert.throws(()=>pack(pairs,[p,q]),/TASK_CHANGED/)
  }
})

test('missing, mixed and incomplete records cannot stand in for measurements',()=>{
  const [a,b]=pair('normal')
  assert.throws(()=>pack([[a]]),/PAIR_REQUIRED/)
  assert.throws(()=>pack([[a,a]]),/DISTINCT_CLIENTS/)
  assert.throws(()=>pack([[a,{...b,completed:false}]]),/INCOMPLETE/)
  assert.throws(()=>pack([[a,{...b,planHash:undefined}]]),/BINDING_REQUIRED/)
  assert.throws(()=>pack([[a,pair('faulty')[1]]]),/PLAN_MISMATCH/)
  assert.throws(()=>pack([[a,{...b,requests:0}]]),/INVALID_REPORT/)
})

test('rechecks all package fields after checksum including malicious payloads',()=>{
  for(const change of [r=>r.extra='private',r=>r.clients[0].version='<img>',r=>r.clients[1].requests++,
    r=>r.clients[1].results[0].server.name='private',r=>r.clients[1].results[0].code='NOT_VISIBLE',
    r=>r.clients[1].results[0].callMs=42]){
    const f=structuredClone(pack([pair('normal')]))
    change(f.rounds[0])
    assert.throws(()=>inspect(f),/CHECKSUM/)
    assert.throws(()=>inspect(resign(f)))
  }
})

test('CLI JSON and Markdown imports agree, reject edited text and existing destinations',t=>{
  const path=scratch(t)
  main(['pack',path('new'),file('normal')])
  const md=path('new/case.md'),json=path('new/case.json')
  const text=main(['review',md])
  assert.equal(main(['review',json]),text)
  assert.equal(main(['review',md,'--json']),main(['review',json,'--json']))
  assert.throws(()=>main(['pack',path('new'),file('normal')]))
  if(process.platform!=='win32')assert.equal(statSync(md).mode&0o777,0o600)
  writeFileSync(md,readFileSync(md,'utf8').replace('2 / 3','3 / 3'))
  assert.throws(()=>main(['review',md]),/INVALID_PACK/)
})

test('four local reports and two local v2 plans support an offline rebound package',t=>{
  const path=scratch(t),p=original(),q=original()
  q.binding.identityHash='a'.repeat(64)
  const list=[...simulated('normal',p,0),...simulated('normal',q,1),p,q].map((data,i)=>{
    const file=path(i+'.json')
    writeFileSync(file,JSON.stringify(data))
    return file
  })
  main(['retest',path('share'),...list.slice(0,4),'--plans',...list.slice(4)])
  const result=JSON.parse(main(['review',path('share/case.md'),'--json']))
  assert.equal(result.kind,'REBOUND_TASK')
  assert.deepEqual(result.changes,['identityHash'])
})

test('standalone baseline reconciles only matching public measurements',t=>{
  const path=scratch(t)
  const newer=pair('normal').map(r=>({...r,startedAt:new Date(Date.parse(r.startedAt)+86400000).toISOString()}))
  writeFileSync(path('after.jsonl'),newer.map(r=>JSON.stringify(r)).join('\n'))
  main(['retest',path('two'),file('normal'),path('after.jsonl')])
  main(['pack',path('one'),file('normal')])
  main(['pack',path('different'),file('faulty')])
  const args=['review',path('two/case.md'),'--baseline']
  assert.equal(JSON.parse(main([...args,path('one/case.json'),'--json'])).baselineCheck,'ANONYMOUS_MEASUREMENTS_MATCH')
  assert.throws(()=>main([...args,path('different/case.md')]),/BASELINE_DIFFERENT/)
})
