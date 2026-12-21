import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {join,resolve} from 'node:path'
import {execute} from './run.mjs'
import {markdown} from './summary.mjs'
import assert from 'node:assert/strict'

const output=resolve(process.argv[2])
mkdirSync(output,{mode:0o700})
const plan=JSON.parse(readFileSync(join(import.meta.dirname,'../monitor/example/plan.json')))
const selected=['codex','claude','pi','workbuddy','sdk']
const save=(key,value)=>writeFileSync(join(output,key),value,{flag:'wx',mode:0o600})
let port=0
for(const mode of ['normal','text-drift','structured-drift','restored']){
  const child=spawn(process.execPath,[join(import.meta.dirname,'../acceptance/server.mjs'),'--port',String(port),...(mode.endsWith('drift')?['--'+mode]:[])],{env:{},stdio:['ignore','pipe','ignore']})
  try{
    const [ready]=await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('Startup')})])
    const endpoint=String(ready).trim()
    assert.match(endpoint,/^http:\/\/127\.0\.0\.1:\d+\/mcp$/)
    if(!port){
      plan.endpoint=endpoint
      port=new URL(endpoint).port
      save('plan.json',JSON.stringify(plan,null,2)+'\n')
    }
    assert.equal(endpoint,plan.endpoint)
    const result=await execute(plan,{selected,authorized:true,endpoint,maxCalls:15,maxPosts:65},()=>{})
    save(mode+'.json',JSON.stringify(result,null,2)+'\n')
    save(mode+'.md',markdown(result))
    console.log(mode,result.summary.calls,result.summary.totals,result.reports.map(r=>r.error??r.results[1].client?.code))
    assert.ok(result.reports.length===5&&result.reports.every(r=>r.completed||(mode==='structured-drift'&&r.client==='sdk'&&r.error==='OUTPUT_SCHEMA')))
  }finally{
    if(child.exitCode===null){
      const done=once(child,'exit')
      child.kill()
      await done
    }
  }
}
