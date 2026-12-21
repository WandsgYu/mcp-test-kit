import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {readMatrix} from '../web/matrix/import.mjs'
import {markdown,summarize} from '../web/matrix/summary.mjs'
const read=file=>readFileSync(new URL('../matrix/evidence/'+file,import.meta.url),'utf8')
const load=(name='normal')=>JSON.parse(read(name+'.json'))
for(const mode of ['normal','text-drift','structured-drift','restored'])test('render exact reviewed markdown for '+mode,()=>{
  const data=load(mode)
  assert.equal(markdown(readMatrix(data)),read(mode+'.md'))
  assert.equal(markdown(readMatrix(data),true),markdown(data,true))
})
test('reject forged counts, versions and mixed sessions',()=>{
  for(const change of [
    d=>d.summary.totals.passed++,
    d=>d.reports[0].version='1.1.2\n| <img>',
    d=>d.reports[0].client='constructor',
    d=>d.reports[0].planHash='0'.repeat(64),
    d=>d.reports[0].results[1].case=3,
    d=>d.reports[0].results[0].server.failed=[2],
    d=>d.reports[0].results[1].attempted=false,
    d=>d.reports[0].clientPages=6,
    d=>d.reports.reverse(),
    d=>d.maxPosts=3,
    d=>d.reports.pop()
  ]){
    const d=load()
    change(d)
    assert.throws(()=>readMatrix(d))
  }
})
test('drop input outside the report projection, even on a halted session',()=>{
  const d=load()
  const r=d.reports[0]
  r.client='pi'
  d.reports=[r]
  d.selected=['pi','codex']
  d.maxCalls=6
  r.error='SECRET'
  r.completed=r.ok=false
  r.results[2]={case:3,visible:true,attempted:true,code:r.error}
  r.results[1].client.extra='SECRET'
  d.summary=summarize(d.reports,d.selected,3)
  const safe=readMatrix(d)
  assert.equal(safe.summary.totals.interrupted,1)
  assert.deepEqual(safe.summary.skipped,['codex'])
  assert.doesNotMatch(JSON.stringify(safe)+markdown(safe),/SECRET/)
})
