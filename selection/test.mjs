import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {program,approve,evaluate,markdown} from './model.mjs'
const file=f=>fileURLToPath(new URL(f,import.meta.url))
const read=f=>JSON.parse(readFileSync(file(f)))
const snap=read('example/snapshot.json')
const plan=read('../monitor/example/plan.json')
const doc=read('example/questions.json')
const route=program(snap,plan)
function mock(steps){
 let requests=0
 return {info:{local:true},stats:()=>({requests}),chat:async payload=>{
  const decision=steps[requests++]
  const data=JSON.stringify(payload)
  assert.doesNotMatch(data,/860|endpoint|https:\/\/|allowedTools|planHash|discoveredAt|expectedSource/)
  if(decision==='fail')throw Error('PROVIDER_TIMEOUT')
  return {toolCalls:decision.map(([name,args={}])=>({name,arguments:args})),model:'local',durationMs:1,usage:null}
 }}
}
const p=[['get_duration']],s=[['get_queued']],h=[['get_indicator_history',{days:3}]]
test('full selection and simulated first page keep model calls distinct from actual MCP calls',async()=>{
 for(const first of [false,true]){
  const r=await evaluate(route,doc,mock([p,s,h]),first)
  assert.equal(r.passed,first?2:3)
  assert.equal(r.providerUsage.requests,r.passed)
  assert.equal(r.mcpCalls,0)
  assert.equal(r.rows[2].status,first?'HIDDEN':'PASS')
  assert.doesNotMatch(JSON.stringify(r)+markdown(r),/get_queued|days|:860[,}]|"860"|最新构建平均耗时/)
 }
})
test('separate tool, argument, missing, and excess selections',async()=>{
 const r=await evaluate(route,doc,mock([s,[],[['get_indicator_history',{days:7,privateField:true}]]]))
 assert.deepEqual(r.rows.map(x=>x.status),['WRONG_TOOL','NO_CALL','ARGUMENTS'])
 assert.deepEqual(r.rows[2].different,[1])
 assert.equal(r.rows[2].extra,1)
 assert.doesNotMatch(JSON.stringify(r)+markdown(r),/privateField/)
 const interrupted=await evaluate(route,doc,mock([[...p,...s],'fail']))
 assert.deepEqual(interrupted.rows.map(x=>x.status),['MULTIPLE','ERROR','SKIPPED'])
 assert.equal(interrupted.complete,false)
 assert.equal(interrupted.providerUsage.requests,2)
})
test('template binds plan, layout, definition and order, all checked before sending',async()=>{
 const wrong=structuredClone(plan)
 wrong.cases[0].args.include=true
 assert.throws(()=>approve(program(snap,wrong),doc),/BINDING/)
 const changed=structuredClone(snap)
 changed.steps[2].count++
 assert.throws(()=>program(changed,plan),/PAGE_SEQUENCE/)
 changed.steps[3].count--
 assert.throws(()=>approve(program(changed,plan),doc),/BINDING/)
 changed.tools[0].name='different'
 assert.throws(()=>program(changed,plan),/DEFINITION/)
 const provider=mock([])
 for(const edit of [x=>x.questions.reverse(),x=>x.questions[1].text='',x=>x.port=9166]){
  const document=structuredClone(doc)
  edit(document)
  await assert.rejects(evaluate(route,document,provider))
 }
 assert.equal(provider.stats().requests,0)
})
test('CLI only permits an explicitly approved local port, and refuses existing output',t=>{
 const out=mkdtempSync(join(tmpdir(),'mcp-route-'))
 t.after(()=>rmSync(out,{recursive:true,force:true}))
 const run=(...opts)=>spawnSync(process.execPath,[file('cli.mjs'),'run',file('example/snapshot.json'),file('../monitor/example/plan.json'),file('example/questions.json'),'--out',out,'--model','lab',...opts],{encoding:'utf8'})
 assert.match(run('--port','9166').stderr,/LOCAL_MODEL_REQUIRED/)
 assert.match(run('--port','443','--allow-local-model').stderr,/LOCAL_MODEL_REQUIRED/)
 assert.match(run('--port','9166','--allow-local-model').stderr,/OUTPUT_EXISTS/)
})
