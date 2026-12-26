import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { approve } from '../selection/model.mjs'
import { program, draft, screen, localProvider } from './writer.mjs'

const read=f=>JSON.parse(readFileSync(new URL(f,import.meta.url)))
const snapshot=read('../selection/example/snapshot.json')
const plan=read('../monitor/example/plan.json')
const setup=program(snapshot,plan)
const names=snapshot.tools.map(t=>t.name)
const questions=read('./example/questions.json')
function mock(outputs) {
  const messages=[]
  return {
    info:{local:true},messages,
    stats:()=>({requests:messages.length}),
    chat:async req=>{
      messages.push(req)
      const x=outputs[messages.length-1]
      if(x instanceof Error)throw x
      return {text:x,durationMs:10,model:'fixture',usage:{input:1,output:2}}
    }
  }
}

test('bound sample generates exactly the selection format',async()=>{
  const provider=mock(questions.questions.map(q=>q.text))
  const {report,document}=await draft(setup,provider)
  assert.deepEqual(document,questions)
  assert.equal(approve(setup,document).length,3)
  assert.equal(report.complete,true)
  assert.equal(report.usage.requests,3)
  assert.equal(report.mcpCalls,0)
  assert.equal(report.rows[0].usage.output,2)
  const body=JSON.stringify(provider.messages)
  assert.doesNotMatch(body,/get_|search_|duration|endpoint|days|properties|860|元\/个|expect|C01|https?:|Hash|definition|mcpservertest/)
  assert.match(body,/3 天/)
})

test('do not send summaries with embedded answers or secret-like material',async()=>{
  const copy=structuredClone(setup)
  copy.definitions[0].function.description='查询演示项目构建排队数860个'
  copy.definitions[1].function.description='查询 api_key 余额'
  copy.plan.cases[2].args.days='https://invalid.example'
  const p=mock([])
  const {document,report}=await draft(copy,p)
  assert.equal(p.messages.length,0)
  assert(report.rows.every(r=>r.status==='REVIEW_INPUT'))
  assert(document.questions.every(q=>q.text===''))
})

test('reject function names including normalization, answer echoes, missing or extra input',()=>{
  for(const candidate of ['今天 get_duration 数据是多少？','查一下ＧＥＴ－ＤＵＲＡＴＩＯＮ？','查一下GET DURATION？',
    '单位是毫秒？','调用出错了？','服务不可用？','耗时是 999 吗？','耗时为八百六十吗？','无法完成查询？',
    '构建平均耗时是多少？还有什么？','<think>test</think>构建平均耗时？','构建平均耗时是多少？\n答：42','{"error":"failed"}']) {
    assert(screen(candidate,plan.cases[0],names),candidate)
  }
  assert(screen('排队数有 ８６０ 吗？',plan.cases[1],names))
  assert(screen('最近构建平均耗时是多少？',plan.cases[2],names))
  assert(screen('近13天构建平均耗时是多少？',plan.cases[2],names))
  assert.equal(screen('近3天构建平均耗时是多少？',plan.cases[2],names),null)
})

test('refusal text, operator errors and model calls never enter pending questions',async()=>{
  const p=mock(['抱歉，无法回答？',new Error('sensitive response'), '从未调用'])
  const {report,document}=await draft(setup,p)
  assert.deepEqual(report.rows.map(r=>r.status),['NON_QUESTION','ERROR','SKIPPED'])
  assert.equal(p.messages.length,2)
  assert.doesNotMatch(JSON.stringify({report,document}),/抱歉|sensitive|从未调用/)
  assert.throws(()=>approve(setup,document),/QUESTION_REQUIRED/)
  const active=await draft(setup,{chat:async()=>({text:'构建平均耗时多少？',toolCalls:[{}]}),stats:()=>({})})
  assert(active.report.rows.every(r=>r.status==='TOOL_CALL'))
  assert(active.document.questions.every(r=>!r.text))
})

test('manual plan revision and mismatched catalog blocked before requesting questions',()=>{
  const revised=structuredClone(plan)
  revised.binding.definitionsHash='0'.repeat(64)
  assert.throws(()=>program(snapshot,revised))
  const old=structuredClone(plan)
  old.version=1
  delete old.binding
  assert.throws(()=>program(snapshot,old),/BOUND_PLAN_REQUIRED/)
})

test('explicit authorization and numeric local ports only',()=>{
  for(const port of ['https://example.com','80','65536','1234/path','1234@evil',' 1234','00123',undefined]) {
    assert.throws(()=>localProvider({authorized:true,port,model:'lab',count:1}),/LOCAL_MODEL_REQUIRED/)
  }
  assert.throws(()=>localProvider({authorized:false,port:'4000',model:'lab',count:1}),/LOCAL_MODEL_REQUIRED/)
  const result=spawnSync(process.execPath,['cli.mjs','fake','fake','--model','x','--port','4000','--out','/'],{
    cwd:import.meta.dirname,encoding:'utf8',env:{}
  })
  assert.equal(result.status,1)
  assert.match(result.stderr,/CHECK_ARGUMENTS/)
})

test('unsafe text is discarded even when another case has a matching numeric input',async()=>{
  const p=mock(['排队数 860 个吗？','构建平均耗时为毫秒吗？','近3天构建平均耗时为860吗？'])
  const {report,document}=await draft(setup,p)
  assert.equal(report.drafted,0)
  assert(document.questions.every(q=>q.text===''))
  assert.doesNotMatch(JSON.stringify(report),/排队数|个|构建平均耗时/)
})
