import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {join} from 'node:path'
import {readFileSync} from 'node:fs'
import {run} from './cli.mjs'
import assert from 'node:assert/strict'
import {inspect} from '../engine/inspect.mjs'
import {bindCatalog} from '../universal/binding.mjs'

const [client,flag]=process.argv.slice(2)
assert.ok(['pi','workbuddy','both'].includes(client)&&(!flag||flag==='--faulty'))
const plan=JSON.parse(readFileSync(join(import.meta.dirname,'../monitor/example/plan.json')))
const service=spawn(process.execPath,[join(import.meta.dirname,'../acceptance/server.mjs'),'--port','0',...(flag?[flag]:[])],
  {env:{},stdio:['ignore','pipe','ignore']})
try {
  const lines=createInterface({input:service.stdout})
  const [target]=await once(lines,'line',{signal:AbortSignal.timeout(5000)})
  lines.close()
  assert.match(target,/^http:\/\/127\.0\.0\.1:\d+\/mcp$/)
  plan.endpoint=target
  if(flag) {
    // Separate lab plan bound to this known faulty fixture. Never change a user plan.
    const s=await inspect({url:target})
    assert.equal(s.ok,true)
    plan.binding=bindCatalog(s.protocol,s.server,s.tools.map(t=>[t.name,t.definitionHash]))
  }
  for(const name of client==='both'?['pi','workbuddy']:[client]) {
    const report=await run(name,plan,{authorized:true,endpoint:target})
    console.log(JSON.stringify({...report,fixture:flag?'faulty':'normal'}))
    assert.equal(report.completed,true)
    assert.equal(report.clientPages,name==='pi'?2:1)
    assert.deepEqual(report.results.map(x=>x.code),[flag?'SERVER_ASSERTION':'OK',flag?'SERVER_ASSERTION':'OK',
      name==='pi'?(flag?'SERVER_ASSERTION':'OK'):'NOT_VISIBLE'])
  }
} finally {
  service.kill()
}
