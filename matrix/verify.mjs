import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {validate} from '../universal/plan.mjs'
import {summarize,markdown} from './summary.mjs'
const read=file=>readFileSync(new URL(file,import.meta.url),'utf8')
const load=name=>JSON.parse(read(name+'.json'))
// Pin the new build fixture separately from the archived run digests.
assert.equal(createHash('sha256').update(read('fixture.mjs')).digest('hex'),'ea23ba9c776e1b66f722cac75d3debaa29fc6362d7d4922702cdb40f663aa14e')
const plan=load('evidence/plan')
const publicPlan=load('../monitor/example/plan')
assert.deepEqual({...plan,endpoint:publicPlan.endpoint},publicPlan)
assert.match(plan.endpoint,/^http:\/\/127\.0\.0\.1:\d+\/mcp$/)
validate(plan)
validate(publicPlan)
// Plan fingerprints from 06d10f1, before the scenario changed.
const historicalLocal='236527d6f8aade29b8e3e6223f0501d282253e969f9b69d0394f9f71242b0937'
const historicalPublic='126b8635246accd0395dfd39ae25f04a266c2d31e0a23ca491c1e38753f58d69'
const seen=new Set()
let calls=0,posts=0
for(const [name,passed] of [['normal',14],['text-drift',12],['structured-drift',8],['restored',14],['public',14]]){
  const data=load((name==='public'?'history/':'evidence/')+name)
  const {reports,selected,summary:s}=data
  assert.deepEqual(selected,['codex','claude','pi','workbuddy','sdk'])
  assert.equal(data.planHash,name==='public'?historicalPublic:historicalLocal)
  assert.deepEqual(reports.map(r=>r.client),selected)
  const modern=summarize(reports,selected,3)
  assert.deepEqual(modern,{channelIssues:[],...s})
  assert.equal(s.totals.passed,passed)
  if(name!=='public'){
    assert.equal(markdown(data),read('evidence/'+name+'.md'))
    calls+=s.calls
    posts+=s.posts
  }
  for(const r of reports){
    assert.ok(!seen.has(r.startedAt))
    seen.add(r.startedAt)
    assert.equal(r.planHash,data.planHash)
    assert.equal(r.clientPages,r.client==='workbuddy'?1:2)
    const count=r.results.filter(x=>x.attempted).length
    assert.equal(r.requests,4+3*count)
    assert.ok(r.scans.length===1+count&&r.scans.every(x=>x.tools===8&&x.pages===2&&x.code==='OK'))
    assert.equal(r.results[0].code,'OK')
    const second=r.results[1]
    assert.equal(second.server.code,name==='structured-drift'?'ASSERTION':'OK')
    if(name!=='public')assert.equal(second.serverText.code,name==='text-drift'?'ASSERTION':'OK')
    const verdicts=name==='structured-drift'?['ASSERTION','ASSERTION','OK','CLIENT_FORMAT','OUTPUT_SCHEMA']:
      name==='text-drift'?['OK','OK','ASSERTION','ASSERTION','OK']:selected.map(()=>'OK')
    assert.equal(second.client.code,verdicts[selected.indexOf(r.client)])
    const stopped=name==='structured-drift'&&r.client==='sdk'
    assert.equal(r.completed,!stopped)
    if(stopped)assert.equal(r.error,'OUTPUT_SCHEMA')
    assert.equal(r.results[2].code,stopped?'BLOCKED':r.client==='workbuddy'?'NOT_VISIBLE':'OK')
  }
}
assert.deepEqual([calls,posts],[55,245])
console.log('4 local rounds, 20 sessions, 55 calls, 245 POST. Hosted target check: 14 calls.')
