import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {driver,choose} from './model.mjs'
import {prepare} from './run.mjs'

const load=p=>JSON.parse(readFileSync(new URL('../'+p,import.meta.url)))
const plan=load('monitor/example/plan.json'),snapshot=load('selection/example/snapshot.json'),questions=load('selection/example/questions.json')
const opts={client:'pi',endpoint:plan.endpoint,model:'fixture',port:9166,maxPosts:24,maxCalls:3,authorized:true,publicFixtures:true,local:true}
const task=plan.cases[2]
const good={name:'mcp__lab__get_indicator_history',rawArguments:'{"days":3}'}
const response=(...toolCalls)=>({text:'Synthetic response',model:'test-model',toolCalls})
const first={tools:snapshot.tools.map(t=>({type:'function',function:{name:'mcp__lab__'+t.name,parameters:t.inputSchema}})),messages:[{role:'user',content:'host private context'}]}
const rpc=(name,args={})=>({jsonrpc:'2.0',id:8,method:'tools/call',params:{name,arguments:args}})
async function start(...answers){
 const captured=[],row={rounds:[],attempted:false}
 let calls=0
 const state=driver({client:'pi',plan,task,question:questions.questions[2].text,row,
   gate:{async call(c,r){calls++;r.server={code:'OK'};r.attempted=true;return {content:[]}}},
   pages:[snapshot.tools],chat:async input=>{captured.push(input);return answers.shift()},remaining:()=>5000})
 await state.mcp({jsonrpc:'2.0',id:1,method:'tools/list'})
 return {state,row,captured,count:()=>calls}
}
for(const [key,value] of Object.entries({authorized:false,local:false,publicFixtures:false,maxCalls:2,maxPosts:0,endpoint:'https://example.org/',client:'other',port:20})){
 test('preflight rejects '+key,()=>assert.throws(()=>prepare(snapshot,plan,questions,{...opts,[key]:value})))
}
test('bind questions and enforce shared HTTP allowance',()=>{
 assert.throws(()=>prepare(snapshot,plan,{...questions,planHash:'a'.repeat(64)},opts))
 const {budget,report}=prepare(snapshot,plan,questions,opts)
 for(let i=0;i<3;i++)budget('tools/call')
 assert.throws(()=>budget('tools/call'),/CALL_LIMIT/)
 for(let i=3;i<24;i++)budget('tools/list')
 assert.throws(()=>budget('initialize'),/POST_LIMIT/)
 assert.equal(report.posts,24)
})
for(const [code,calls] of [
 ['NO_CALL',[]],['MULTIPLE_CALLS',[good,good]],['WRONG_TOOL',[{...good,name:'mcp__lab__get_duration'}]],
 ['WRONG_ARGUMENTS',[{...good,rawArguments:'{"days":"3"}'}]],['INVALID_ARGUMENTS',[{...good,rawArguments:'{"days":2,"days":3}'}]]
]){
 test(code+' leaves gateway closed',async()=>{
   const {state,count,row}=await start(response(...calls))
   assert.ok((await state.next(first)).content)
   assert.equal(row.outcome,code)
   await assert.rejects(state.mcp(rpc(task.tool,task.args)),/UNREQUESTED/)
   assert.equal(count(),0)
 })
}
test('empty exposure does not invoke a model or a tool',async()=>{
 const {state,captured,row}=await start()
 await state.next({...first,tools:[]})
 assert.equal(row.outcome,'NOT_VISIBLE')
 assert.equal(captured.length,0)
 assert.equal(choose(response(good),task,false),'NOT_VISIBLE')
})
test('a changed argument after a correct proposal consumes permission without forwarding',async()=>{
 const {state,count}=await start(response(good))
 await state.next(first)
 await assert.rejects(state.mcp(rpc(task.tool,{days:4})),/ARGUMENT_MISMATCH/)
 await assert.rejects(state.mcp(rpc(task.tool,task.args)),/UNREQUESTED/)
 assert.equal(count(),0)
})
test('one matching request, no host context and no tools on the answer turn',async()=>{
 const {state,row,captured,count}=await start(response(good),response())
 const cmd=await state.next(first)
 assert.equal(cmd.tool_calls[0].function.arguments,good.rawArguments)
 assert.equal(captured[0].messages.length,2)
 assert.equal(captured[0].messages[1].content,questions.questions[2].text)
 assert.ok(!JSON.stringify(captured[0]).includes('host private context'))
 const call=rpc(task.tool,task.args)
 const [a,b]=await Promise.allSettled([state.mcp(call),state.mcp(call)])
 assert.deepEqual([a.status,b.status],['fulfilled','rejected'])
 const content=JSON.stringify({durations:[1,2,3]})
 await state.next({...first,messages:[{role:'tool',tool_call_id:cmd.tool_calls[0].id,content}]})
 assert.equal(count(),1)
 assert.deepEqual(captured[1].tools,[])
 assert.equal(captured[1].messages.at(-1).content,content)
 assert.equal(state.final,'Synthetic response')
 assert.equal(row.outcome,'EVIDENCE')
 await assert.rejects(state.next(first),/TURN/)
})

import {compare,summary,validate} from './compare.mjs'
// Generated in memory. This exercises the viewer contract without claiming a client run.
function result(key) {
 const client=key.startsWith('workbuddy')?'workbuddy':'pi'
 const layout=key.endsWith('merged')?'merged':'original'
 const day=['first','pi-original','pi-merged','workbuddy-original','workbuddy-merged'].indexOf(key)+1
 const stamp=i=>new Date(Date.UTC(2026,0,day,0,0,i)).toISOString()
 const rows=plan.cases.map((c,i)=>{
   const visible=key!=='workbuddy-original'||i!==2
   const attempted=visible&&(key!=='first'||i===2)
   const check={code:'OK',failed:[]}
   const row={case:i+1,started:stamp(i+1),version:client==='pi'?'1.10.0':'2.191.3',
     outcome:attempted?'EVIDENCE':visible?'NO_CALL':'NOT_VISIBLE',attempted,visible,terminalMatch:attempted,
     sizes:[4,4],pagesRead:layout==='merged'||client==='workbuddy'?1:2,declared:key==='workbuddy-original'?4:8,
     rounds:Array.from({length:attempted?2:1},()=>({ms:1,input:2,output:1,model:'test-double'})),
     scans:Array.from({length:attempted?2:1},()=>({code:'OK',tools:8,pages:2})),requests:attempted?7:4}
   if(attempted) Object.assign(row,{server:check,client:check,code:'OK',callMs:1,
     proposed:[snapshot.tools.findIndex(t=>t.name===c.tool)+1],answer:['72150 毫秒','860 个','72000、72075、72150 毫秒'][i]})
   return row
 })
 const calls=rows.filter(r=>r.attempted).length,requests=rows.length+calls
 return {format:'agent-trial/1',completed:true,client,layout,planHash:questions.planHash,questionsHash:'c'.repeat(64),
   time:stamp(0),os:'darwin',maxCalls:3,maxPosts:24,calls,evidence:calls,posts:rows.reduce((n,x)=>n+x.requests,0),
   usage:{input:2*requests,output:requests,requests,completed:requests,retries:0},rows}
}
test('compare synthetic missing, successful and recovered calls',()=>{
 const all=['first','pi-original','pi-merged','workbuddy-original','workbuddy-merged'].map(k=>validate(result(k)))
 assert.deepEqual(all.map(x=>[x.calls,x.evidence,x.posts,x.usage.requests]),[[1,1,15,4],[3,3,21,6],[3,3,21,6],[2,2,18,5],[3,3,21,6]])
 assert.deepEqual(compare(all[0],all[1]).map(r=>r.change),['GAIN','GAIN','BOTH'])
 assert.deepEqual(compare(all[3],all[4]).map(r=>r.change),['BOTH','BOTH','GAIN'])
 assert.doesNotMatch(summary(all[3],all[4]),/72150|860|2026|mcp__|耗时|test-double/)
})
test('reject mismatched, duplicated and inconsistent reports',()=>{
 const a=result('pi-original')
 for(const mutation of [r=>r.planHash='a'.repeat(64),r=>r.questionsHash='b'.repeat(64),r=>r.rows[0].attempted=false,
   r=>r.rows[0].terminalMatch=false,r=>r.rows[0].server.code='FAILED',r=>r.rows[0].version='unknown',
   r=>r.evidence=2,r=>r.posts++,r=>r.usage.input++,r=>r.rows[1].started=a.rows[1].started]){
   const b=result('pi-merged')
   mutation(b)
   assert.throws(()=>compare(a,b))
 }
 assert.throws(()=>compare(a,a))
})
