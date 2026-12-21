// Fixed synthetic data only. Every instruction comes from the local script below.
import {sandbox} from './sandbox.mjs'
import {cases,service} from '../inventory_lab/fixture.mjs'
import {chunks} from '../runner_ci/run.mjs'
import {listen} from '../model_clients/relay.mjs'
import {release} from 'node:os'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'

assert.equal(process.argv.length,2)
const target='mcp__lab__get_inventory'
const call=(res,name,args,id)=>chunks(res,{tool_calls:[{index:0,id,type:'function',function:{name,arguments:JSON.stringify(args)}}]})
async function check(mode){
 const listing=mode==='list',consent=mode==='default'
 const fixture=await service(listing||consent?'baseline':mode)
 const path='/'+randomUUID()+'/v1'
 const report={os:process.platform,arch:process.arch,release:release(),node:process.version,mode,start:new Date().toISOString(),
   environment:process.env.GITHUB_ACTIONS==='true'?'github-hosted':'local',stage:'setup',trace:fixture.trace,auxiliary:[]}
 const chain=[]
 const model=await listen(path+'/chat/completions',(body,res)=>{
   const names=body.tools.map(t=>t.function.name)
   if(!names.includes('tool_search')){
     if(names.length===1&&names[0]==='respond_in_schema'){
       assert.ok(consent&&chain.length===2)
       report.auxiliary.push('schema')
     }else{
       assert.ok(chain.length===3)
       report.auxiliary.push('after')
     }
     return chunks(res,{content:'Done'})
   }
   const tools=body.messages.filter(m=>m.role==='tool')
   assert.ok(!listing&&body.stream&&names.includes('tool_call')&&!names.includes(target))
   assert.equal(tools.length,chain.length)
   if(!tools.length){
     chain.push('search')
     return call(res,'tool_search',{query:'get_inventory'},'call_lookup')
   }
   const last=tools.at(-1)
   assert.equal(last.content.length,1)
   const text=last.content[0].text
   if(tools.length===1){
     assert.equal(last.tool_call_id,'call_lookup')
     const data=JSON.parse(text.match(/<function>(.*?)<\/function>/s)[1])
     assert.equal(data.name,target)
     assert.equal(data.serverName,'lab')
     assert.equal(data.parametersJsonSchema.type,'object')
     chain.push('call')
     return call(res,'tool_call',{name:target,arguments:{}},'call_inventory')
   }
   assert.equal(tools.length,2)
   assert.equal(last.tool_call_id,'call_inventory')
   if(consent){
     assert.match(text,/bridge refused.*confirmation/)
     report.refused=true
   }else{
     report.sent=cases[mode]
     report.received=text.split('\n').map(line=>{
       const obj=JSON.parse(line)
       assert.equal(obj.unit,'t')
       assert.ok([860,950].includes(obj.value))
       return obj.value
     })
   }
   chain.push('answer')
   return chunks(res,{content:'Done'})
 })
 try{
   await sandbox([fixture.api.port,model.port],async({env,settings,cli})=>{
     report.stage='version'
     assert.equal(await cli('--version'),'0.30.9')
     report.version='0.30.9'
     env.OPENAI_API_KEY='local-only'
     env.OPENAI_BASE_URL=model.url+path
     env.OPENAI_MODEL='scripted'
     await settings({mcpServers:{lab:{httpUrl:fixture.url,trust:true}},telemetry:{enabled:false},general:{enableAutoUpdate:false}})
     report.stage='client'
     if(listing){
       assert.match(await cli('mcp','list'),/Connected/)
     }else{
       // Disposable home, no credential, fixed trusted mock tool and scripted model.
       const modeArgs=consent?[]:['--approval-mode','yolo']
       const reply=JSON.parse(await cli('--auth-type','openai','--model','scripted',...modeArgs,'--output-format','json','-p','Read inventory.'))
       assert.ok(reply)
       report.stage='observe'
       assert.deepEqual(chain,['search','call','answer'])
     }
   })
   report.chain=chain
   report.stage='verify'
   assert.ok(!fixture.api.failure&&!model.failure)
   assert.equal(report.trace.filter(k=>k==='tools/call').length,listing||consent?0:1)
   assert.ok(report.trace.includes('initialize'))
   if(!listing)assert.ok(report.trace.includes('tools/list'))
   report.stage='complete'
 }catch(e){
   report.error=e.killed?'TIMEOUT':e.code==='ERR_ASSERTION'?'CHECK':'CLIENT'
   process.exitCode=1
 }finally{
   fixture.api.dispose();model.dispose()
   console.log(JSON.stringify(report))
 }
}
for(const mode of ['list','default',...Object.keys(cases)])await check(mode)
