import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {once} from 'node:events'
import {createHash} from 'node:crypto'
import {plan,suite} from './plans.mjs'
import {hiddenRows,hiddenCases} from './holdout.mjs'
import {ledger,listen} from './fixture.mjs'
import {query as single} from './single.mjs'
import {query as before} from './before.mjs'
import {query as after} from './after.mjs'
import {run} from '../universal/runner.mjs'
import {validate} from '../universal/plan.mjs'
import {markdown} from '../universal/report.mjs'
const read=file=>readFileSync(new URL(file,import.meta.url),'utf8')
const load=name=>JSON.parse(read('evidence/'+name+'.json'))
const proposal=load('proposal')
assert.deepEqual(proposal.inputs.map(x=>x.path),['before.mjs','evidence/plan.json','evidence/before.Fix.md','evidence/before.json'])
for(const item of proposal.inputs)assert.equal(createHash('sha256').update(read(item.path)).digest('hex'),item.sha256)
assert.equal(proposal.module+'\n',read('after.mjs'))
const short=load('brief-proposal')
assert.deepEqual(short.inputs.map(x=>x.path),['before.mjs','evidence/brief.md'])
for(const item of short.inputs)assert.equal(createHash('sha256').update(read(item.path)).digest('hex'),item.sha256)
assert.equal(short.module,read('single.mjs'))
const verdict=r=>r.results.map(({id,status,code,change,assertions})=>({id,status,code,change,assertions}))
for(const [prefix,rows,cases] of [['',ledger,suite],['holdout-',hiddenRows,hiddenCases]]){
  const original=load(prefix+'plan')
  assert.deepEqual(original,plan(original.endpoint,cases))
  let query=before
  const server=listen((...args)=>query(...args),rows)
  try{
    await once(server,'listening')
    const local=plan('http://127.0.0.1:'+server.address().port+'/mcp',cases)
    let previous
    for(const phase of ['before','after','single']){
      const name=prefix+phase
      const saved=load(name)
      assert.equal(saved.planHash,validate(original))
      assert.equal(markdown(saved,true),read('evidence/'+name+'.Fix.md'))
      assert.equal(markdown(saved),read('evidence/'+name+'.md'))
      assert.ok(saved.complete&&saved.calls===cases.length)
      assert.ok(saved.preflight.length===1&&saved.preflight[0].code==='OK')
      if(previous){
        assert.ok(Date.parse((phase==='single'?short:proposal).finishedAt)<=Date.parse(saved.startedAt))
        assert.equal(saved.baseline,load(prefix+'before').runId)
        assert.ok(saved.ok&&saved.results.every(r=>r.definitionChanged===false))
        query=phase==='single'?single:after
      }else assert.ok(Date.parse(saved.startedAt)<Date.parse(proposal.startedAt))
      const result=await run(local,{previous})
      assert.deepEqual(verdict(result),verdict(saved))
      console.log(name,result.counts.PASS+'/'+cases.length)
      if(!previous)previous=result
    }
  }finally{server.close()}
}
