import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {compare,fixedPlan,measure} from './run.mjs'
import {server,init} from '../generation/generate.mjs'
import {validate} from '../universal/plan.mjs'

const plan=await fixedPlan()
const planHash=validate(plan)
const values=['毫秒',860,3]
const calls=plan.cases.map(({tool,args},index)=>({
  jsonrpc:'2.0',id:index+2,method:'tools/call',params:{name:tool,arguments:args}
}))
const [, ...replies]=server([...init,...calls])
assert.equal(replies.length,calls.length)
for(const [i,{id,result}] of replies.entries()){
  assert.equal(id,calls[i].id)
  assert.ok(result&&!result.isError)
  assert.equal(measure(plan.cases[i].id,result.structuredContent),values[i])
}
console.log('Local fixture passed three read-only checks. No client sessions were executed.')
for(const file of process.argv.slice(2)){
  const rows=readFileSync(file,'utf8').trim().split(/\r?\n/).map(JSON.parse)
  assert.deepEqual(rows.map(r=>[r.client,r.layout]),[['pi','paged'],['pi','merged'],['workbuddy','paged'],['workbuddy','merged']])
  assert.equal(new Set(rows.map(r=>r.startedAt)).size,4)
  for(const row of rows){
    assert.ok(Number.isFinite(Date.parse(row.startedAt)))
    assert.ok(['local-fixture','public-https'].includes(row.origin))
    assert.equal(row.origin,rows[0].origin)
    assert.equal(row.os,rows[0].os)
    assert.equal(row.planHash,planHash)
    const actual=compare(row)
    assert.notEqual(actual.comparison,'REGRESSION')
    assert.deepEqual(actual,{ok:row.ok,comparison:row.comparison,passed:row.passed})
    for(const [i,item] of row.results.entries()){
      if(actual.comparison==='KNOWN_PAGE_GAP'&&i===2)continue
      assert.equal(item.upstreamValue,values[i])
      assert.equal(item.clientValue,values[i])
    }
    console.log(row.client,row.layout,actual.comparison,actual.passed+'/3')
  }
}
