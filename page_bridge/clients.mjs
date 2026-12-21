// Drive two real CLIs against the same local service with each presentation mode.
import {randomUUID} from 'node:crypto'
import {release} from 'node:os'
import assert from 'node:assert/strict'
import {session as runClient,bridgeHost,chunks} from '../runner_ci/run.mjs'
import {listen} from '../model_clients/relay.mjs'
import {launch} from '../raw_client/isolate.mjs'
import {observed} from '../raw_client/guard.mjs'
import {fixture,options} from './fixture.mjs'
import {openBridge} from './bridge.mjs'

assert.equal(process.argv.length,2)
const hosted=bridgeHost(process.env)
assert.ok(hosted||(!process.env.GITHUB_ACTIONS&&process.platform==='darwin'))
async function measure(plan,client,layout,delivery){
  const bridge=await openBridge(plan,options(plan,{layout,delivery}))
  const path='/'+randomUUID()+'/v1'
  const started=new Date().toISOString()
  let pending,version,turns=0,finished=false
  const visible=[],received=[]
  const model=await listen(path+'/chat/completions',(body,res)=>{
    const names=body.tools.map(t=>t.function.name)
    const history=body.messages.filter(m=>m.role==='tool')
    assert.equal(history.length,turns)
    if(pending){
      const last=history.at(-1)
      assert.equal(last.tool_call_id,pending.id)
      const {index}=pending
      const rule=delivery==='values'?plan.cases[index]:{expect:[{path:'verdict',equals:'PASS'},{path:'case',equals:index+1}]}
      received.push(observed(client,last.content,rule).code)
      pending=null
    }
    while(visible.length<plan.cases.length){
      const index=visible.length,c=plan.cases[index]
      const name='mcp__lab__'+c.tool
      visible.push(names.includes(name))
      if(!visible[index])continue
      const id='bridge_'+(++turns)
      pending={id,index}
      return chunks(res,{tool_calls:[{index:0,id,type:'function',function:{name,arguments:JSON.stringify(c.args)}}]})
    }
    finished=true
    chunks(res,{content:'Done'})
  })
  let report
  try{
    await runClient(!hosted,client,[model.port,bridge.port],()=>55000,async sandbox=>{
      version=sandbox.version
      await launch(client,sandbox,bridge.url,model.url+path,6)
    })
    assert.ok(finished&&!model.failure)
  }finally{
    model.dispose()
    report=await bridge.close()
    console.log(JSON.stringify({os:process.platform,arch:process.arch,release:release(),hosted,started,node:process.version,
      client,version,layout,delivery,visible,received,finished,offered:report.offered,pages:report.clientPages,
      source:report.scans.map(x=>x.pages),posts:report.requests,cases:report.results.map(r=>r.code),refusals:report.refusals,ms:report.durationMs}))
  }
  const missing=client==='workbuddy'&&layout==='paged'
  assert.deepEqual(visible,[true,true,!missing])
  assert.deepEqual(received,Array(missing?2:3).fill('OK'))
  assert.equal(report.requests,missing?10:13)
  assert.equal(report.refusals,0)
  assert.deepEqual(report.results.map(r=>r.code),['PASS','PASS',missing?'UNUSED':'PASS'])
}
await fixture(async plan=>{
  for(const client of ['workbuddy','pi'])for(const layout of ['paged','flat'])for(const delivery of ['checks','values']){
    await measure(plan,client,layout,delivery)
  }
})
