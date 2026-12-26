import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {fixedPlan,compare,hosted,measure} from './run.mjs'

const read=name=>readFileSync(join(import.meta.dirname,name),'utf8')
import {validate} from '../universal/plan.mjs'

// Deterministic test doubles exercise scoring. No real client sessions are implied.
const plan=await fixedPlan()
function synthetic(client,layout){
  const gap=client==='workbuddy'&&layout==='paged'
  const passed=gap?2:3
  const results=plan.cases.map(({id,tool},i)=>{
    if(i===2&&gap)return {id,tool,visible:false,attempted:false,code:'NOT_VISIBLE'}
    const upstreamValue=['毫秒',860,3][i]
    return {id,tool,visible:true,attempted:true,code:'OK',server:{code:'OK'},client:{code:'OK'},upstreamValue,clientValue:upstreamValue}
  })
  return {format:'public-build-clients/1',planHash:validate(plan),client,layout,origin:'synthetic-test',results,
    version:client==='pi'?'1.10.0':'2.191.3',completed:true,driver:'scripted-local-sse',inference:false,
    protocol:'2025-11-25',upstreamPages:[4,4],presentedPages:layout==='paged'?[4,4]:[8],
    requests:4+3*passed,scans:Array.from({length:1+passed},()=>({code:'OK',pages:2,tools:8})),
    firstTurnTools:gap?4:8,clientPages:layout==='paged'&&!gap?2:1,passed,ok:!gap,
    comparison:gap?'KNOWN_PAGE_GAP':'ALL_PASS'}
}
const rows=['pi','workbuddy'].flatMap(client=>['paged','merged'].map(layout=>synthetic(client,layout)))

test('fixed website plan is accepted without runtime options',async()=>{
  const plan=await fixedPlan()
  assert.equal(plan.endpoint,'https://mcpservertest.com/mcp')
  assert.deepEqual(plan.cases.map(c=>[c.tool,c.args,c.expect]),[
    ['get_duration',{},[{path:'unit',equals:'毫秒'}]],
    ['get_queued',{},[{path:'value',equals:860}]],
    ['get_indicator_history',{days:3},[{path:'durations',length:3}]]
  ])
  const env={GITHUB_ACTIONS:'true',RUNNER_ENVIRONMENT:'github-hosted',GITHUB_EVENT_NAME:'workflow_dispatch',
    GITHUB_REF:'refs/heads/main',GITHUB_REPOSITORY:'WandsgYu/mcp-test-kit',GITHUB_WORKFLOW:'Public build client regression'}
  assert.equal(hosted(env),true)
  for(const key of Object.keys(env))assert.equal(hosted({...env,[key]:'other'}),false)
  const yaml=read('workflow.yml')
  assert.match(yaml,/permissions: \{\}/)
  assert.match(yaml,/github.event.repository.private == false/)
  assert.doesNotMatch(yaml,/pull_request|inputs:|secrets\.|workflow_call/)
})

test('reject arguments and non-hosted execution before accessing any service',()=>{
  for(const args of [[],['--endpoint','https://example.org'],['--token-stdin']]){
    const p=spawnSync(process.execPath,[join(import.meta.dirname,'run.mjs'),...args],{env:{},encoding:'utf8',timeout:5000})
    assert.equal(p.status,2)
    assert.equal(p.stdout,'')
    assert.doesNotMatch(p.stderr,/example.org/)
  }
})

test('synthetic scoring covers both CLI paths and pagination modes',()=>{
  assert.deepEqual(rows.map(row=>[row.client,row.layout,row.clientPages,row.firstTurnTools,row.passed,row.requests]),[
    ['pi','paged',2,8,3,13],['pi','merged',1,8,3,13],
    ['workbuddy','paged',1,4,2,10],['workbuddy','merged',1,8,3,13]
  ])
  for(const row of rows){
    assert.equal(row.origin,'synthetic-test')
    assert.deepEqual(compare(row),{ok:row.ok,comparison:row.comparison,passed:row.passed})
    assert.equal(row.comparison,row.passed===2?'KNOWN_PAGE_GAP':'ALL_PASS')
    assert.equal(row.ok,row.passed===3)
    assert.deepEqual(row.results.map(r=>r.upstreamValue),['毫秒',860,row.ok?3:undefined])
    assert.deepEqual(row.results.map(r=>r.clientValue),row.results.map(r=>r.upstreamValue))
  }
})

test('known gap cannot mask a different failure or incomplete evidence',()=>{
  for(const mutate of [r=>r.format="other",r=>r.planHash="other",r=>r.completed=false,r=>r.results[0].clientValue=null,r=>r.results[1].server.code='ASSERTION',
    r=>r.results[2].attempted=true,r=>r.scans.pop(),r=>r.requests++,r=>r.firstTurnTools=5,
    r=>r.driver='other',r=>r.results[1].clientValue='860',r=>r.version='other',r=>r.upstreamPages=[8]]){
    const r=structuredClone(rows[2])
    mutate(r)
    assert.equal(compare(r).comparison,'REGRESSION')
  }
})
test('other content never enters measurement fields',()=>{
  assert.equal(measure('C01',{unit:'unexpected text'}),null)
  assert.equal(measure('C02',{value:'unexpected text'}),null)
  assert.equal(measure('C03',{durations:['private entry']}),1)
})
