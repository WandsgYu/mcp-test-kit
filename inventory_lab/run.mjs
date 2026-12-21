import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {mkdtemp,rm} from 'node:fs/promises'
import {join,delimiter} from 'node:path'
import {tmpdir,release} from 'node:os'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {cases,service,task,tool,result,values} from './fixture.mjs'
import {controller} from '../raw_client/guard.mjs'
import {listen} from '../model_clients/relay.mjs'
import {launch,profile} from '../raw_client/isolate.mjs'
import {session,chunks,inventoryHost} from '../runner_ci/run.mjs'

const hosted=inventoryHost(process.env)
const exec=promisify(execFile)
const scripted=['pi','workbuddy']
const names=['codex','claude','sdk',...scripted]
const selected=hosted?[process.env.STOCK_CLIENT]:names
assert.ok(process.argv.length===2&&process.versions.node.startsWith('24.'))
assert.ok(hosted||(!process.env.GITHUB_ACTIONS&&process.platform==='darwin'&&process.env.STOCK_REHEARSE==='1'))
assert.ok(selected.every(x=>names.includes(x)))

async function native(client,mode){
 const server=await service(mode)
 const home=await mkdtemp(join(hosted?tmpdir():'/private/tmp','inventory-home-'))
 const env={HOME:home,USERPROFILE:home,TEMP:home,TMP:home,TMPDIR:home,PATH:process.env.PATH,PYTHONUTF8:'1'}
 if(hosted){
   for(const k of ['SYSTEMROOT','WINDIR','COMSPEC','PATHEXT'])if(process.env[k])env[k]=process.env[k]
   env.PATH=join(process.env.RUNNER_TEMP,'pinned-cli')+delimiter+env.PATH
   env.INVENTORY_CI='synthetic-only'
   if(process.platform==='win32')env.APPDATA=env.LOCALAPPDATA=home
 }
 try{
   const input={client,url:server.url}
   if(!hosted){
     input.policy=profile(home,[server.api.port],'@NATIVE@')+'\n(allow file-read-metadata (literal "/etc") (literal "/var") (literal "/tmp"))'
     input.timeout=45000
     input.cases=[{index:0,...task}]
   }
   const path=join(import.meta.dirname,hosted?'hosted.py':'../matrix/drive.py')
   const run=exec(hosted?'python':'python3.12',['-IB',path],{env,cwd:home,timeout:60000,maxBuffer:1024*1024})
   run.child.stdin.on('error',()=>{})
   run.child.stdin.end(JSON.stringify(input))
   const {stdout}=await run
   const events=stdout.trim().split('\n').map(JSON.parse)
   assert.equal(events.length,3)
   assert.equal(events[2].visible,1)
   assert.ok(!server.api.failure)
   return {version:events[0].version,trace:server.trace,received:values(events[1].reply)}
 }finally{
   server.api.dispose()
   await rm(home,{recursive:true,force:true,maxRetries:5})
 }
}

async function script(client,mode){
 const report={clientPages:0,results:[{}]}
 const plan={binding:{protocol:'2025-11-25'},cases:[task]}
 const state=controller(client,plan,report,{async call(c,row){row.server={code:'OK'};return result(mode)}},[[tool]])
 const server=await service(mode,state)
 const path='/'+randomUUID()+'/v1'
 let received,version
 const model=await listen(path+'/chat/completions',(body,res)=>{
   const last=body.messages.filter(x=>x.role==='tool').at(-1)
   const next=state.next(body)
   if(last){
     const content=client==='pi'?[{type:'text',text:last.content}]:JSON.parse(last.content)
     received=values({content})
   }
   chunks(res,next)
 })
 try{
   const start=performance.now()
   const budget=()=>Math.max(1,Math.floor(60000-performance.now()+start))
   await session(!hosted,client,[server.api.port,model.port],budget,async sandbox=>{
     version=sandbox.version
     await launch(client,sandbox,server.url,model.url+path,3)
   })
   assert.ok(received&&state.finished&&!model.failure&&!server.api.failure)
   return {version,trace:server.trace,received}
 }finally{model.dispose();server.api.dispose()}
}
for(const client of selected){
 for(const mode of Object.keys(cases)){
   const start=performance.now()
   const meta={client,mode,started:new Date().toISOString(),os:process.platform,arch:process.arch,release:release(),node:process.version,
     environment:hosted?'github-hosted':'local',observedAt:client==='codex'?'app-server':client==='sdk'?'sdk-result':'model-request'}
   try{
     const outcome=await (scripted.includes(client)?script:native)(client,mode)
     assert.match(outcome.version,/^\d+\.\d+\.\d+[a-zA-Z0-9.\-]{0,32}$/)
     assert.equal(outcome.trace.filter(x=>x==='tools/call').length,1)
     const [text,structured]=cases[mode]
     console.log(JSON.stringify({...meta,ms:Math.round(performance.now()-start),sent:{text,structured},...outcome}))
   }catch(e){
     console.error(client,mode,'failed',e.name,e.code??'')
     process.exitCode=1
   }
 }
}
