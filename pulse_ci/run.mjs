import {session as probe} from '../pulse/check.mjs'
import {pulseHost,session,chunks} from '../runner_ci/run.mjs'
import {launch} from '../raw_client/isolate.mjs'
import {listen} from '../model_clients/relay.mjs'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {mkdtemp,rm} from 'node:fs/promises'
import {join,delimiter} from 'node:path'
import {tmpdir,release} from 'node:os'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'

const client=process.env.STOCK_CLIENT,exec=promisify(execFile)
const versions={codex:'0.179.0',claude:'2.1.353',sdk:'1.30.0',pi:'1.10.0',workbuddy:'2.191.3'}
async function native({url,code}){
 const home=await mkdtemp(join(tmpdir(),'probe-client-'))
 try{
   const env={HOME:home,USERPROFILE:home,TEMP:home,TMP:home,TMPDIR:home,PYTHONUTF8:'1',PULSE_CI:'synthetic-only',
     PATH:join(process.env.RUNNER_TEMP,'pinned-cli')+delimiter+process.env.PATH}
   for(const k of ['SYSTEMROOT','WINDIR','COMSPEC','PATHEXT'])if(process.env[k])env[k]=process.env[k]
   if(process.platform==='win32')env.APPDATA=env.LOCALAPPDATA=home
   const job=exec('python',['-IB',join(import.meta.dirname,'drive.py')],{env,cwd:home,timeout:110000,maxBuffer:1048576})
   job.child.stdin.on('error',()=>{})
   job.child.stdin.end(JSON.stringify({url,client,code}))
   return JSON.parse((await job).stdout)
 }finally{await rm(home,{recursive:true,force:true,maxRetries:5})}
}
async function scripted({url,code}){
 const path='/'+randomUUID()+'/v1'
 const name='mcp__lab__read_probe_code'
 let version,visible,matched=false,asked=false,done=false
 const model=await listen(path+'/chat/completions',(body,res)=>{
   assert.ok(!done)
   const history=body.messages.filter(x=>x.role==='tool')
   const tools=body.tools.map(t=>t.function.name).filter(x=>x.startsWith('mcp__lab__'))
   visible??=tools.length
   if(!asked&&tools.includes(name)){
     asked=true
     assert.equal(history.length,0)
     return chunks(res,{tool_calls:[{index:0,id:'call_probe',type:'function',function:{name,arguments:'{}'}}]})
   }
   if(asked){
     assert.equal(history.length,1)
     assert.equal(history[0].tool_call_id,'call_probe')
     const content=JSON.parse(history[0].content)
     const value=client==='pi'?content:JSON.parse(content.find(x=>x.type==='text').text)
     assert.deepEqual(value,{code})
     matched=true
   }
   done=true
   chunks(res,{content:'Done'})
 })
 try{
   await session(false,client,[model.port],()=>90000,async sandbox=>{
     version=sandbox.version
     await launch(client,sandbox,url,model.url+path,3)
   })
   assert.ok(!model.failure&&done)
   return {version,visible,matched}
 }finally{model.dispose()}
}
async function run(layout){
 const meta={layout,client,os:process.platform,arch:process.arch,node:process.version,release:release(),time:new Date().toISOString()}
 let row={...meta,stage:'start'}
 try{
   await probe(layout,async s=>{
     row.stage='client'
     let result
     try{result=await (['pi','workbuddy'].includes(client)?scripted:native)(s)}catch{}
     const log=await s.status()
     row.trace=log.events.map(e=>[e.method,e.page??e.tool??e.protocol??null])
     assert.ok(result&&result.version===versions[client]&&[1,2].includes(result.visible)&&typeof result.matched==='boolean')
     row={...row,version:result.version,visible:result.visible,matched:result.matched,stage:'verify'}
     assert.ok(log.hello>=1&&log.first>=1)
     assert.equal(log.calls,Number(result.matched))
     if(!result.matched)assert.ok(client==='workbuddy'&&layout==='paged'&&!log.second&&result.visible===1)
     else if(layout==='paged')assert.ok(log.second>=1)
   })
   row.stage='complete'
 }catch{
   process.exitCode=1
 }
 console.log(JSON.stringify(row))
}
if(!pulseHost(process.env)||!Object.hasOwn(versions,client)||process.argv.length!==2||process.env.NODE_TLS_REJECT_UNAUTHORIZED){
 process.exitCode=2
}else for(const layout of ['paged','single'])await run(layout)
