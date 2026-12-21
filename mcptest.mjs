#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, mkdirSync, statSync, lstatSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, delimiter, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { validate, baseline, PlanError } from './universal/plan.mjs'
import { run } from './universal/runner.mjs'
import { markdown } from './universal/report.mjs'
import { inspect } from './engine/inspect.mjs'
import { render } from './engine/render.mjs'
import { execute } from './acceptance/execute.mjs'
import { rebuild } from './acceptance/report.mjs'

const help = `MCP Server Test · Node.js 22+
Usage: node mcptest.mjs COMMAND [options]

Start offline
  doctor [--json]                         Check dependencies without signing in
  demo [--out NEW_DIR]                    Inspect, exercise, diagnose and retest synthetic copper data
  quality PLAN.json [--lang zh|en] [--json]  Find conflicting assertions and gaps offline
  validate --config PLAN.json             Validate a read-only plan locally
  harness list                            List installed clients and adapters

Inspect a release
  connect | check TARGET                  Initialize and discover tools
  inspect | analyze TARGET [--out PREFIX] Discover and analyze contracts
  call TARGET --tool NAME --args JSON     Explicitly invoke one tool
  diff FIRST.json SECOND.json             Compare inspection snapshots
  TARGET = URL | --config PLAN.json | -- COMMAND [ARGS...]
  Use --token-env NAME for a remote bearer token. Place options before --.

Design and run approved cases
  design draft|select|compile|verify ...   Review test cases from an inspection snapshot
  retest FIRST.json SECOND.json [--out FILE.md] [--json] [--en]
  test --config PLAN.json [--out NEW_DIR] [--token-env NAME] [--baseline REPORT.json]
  run --config PLAN.json                  Business checks only, same options as test
  monitor --config PLAN.json --count N --interval SECONDS --max-calls N --out NEW_DIR
  trend --out NEW_DIR REPORT.json ...     Group runs by plan and measure recoveries
  repair --config PLAN.json --report REPORT.json --out NEW.md [--examples] [--en]
  parity --map FILE|--auto --api FILE --mcp FILE [--web FILE]   Compare two or three JSON samples
  share pack|retest|review ...            Remove paths and times from a Pi / WorkBuddy comparison
  matrix --demo --clients codex,claude,pi,workbuddy,sdk --out NEW_DIR  Compare clients on macOS
  client pi|workbuddy|compare ...        Local client checks on macOS, offline report comparison
  questions SNAPSHOT PLAN ...            Draft natural questions with a local model
  trial pi|workbuddy SNAPSHOT PLAN QUESTIONS ...  Run a Mac client with local model selection
  route prepare|run ...                  Test model selection locally, without executing tools
  review SNAPSHOT.json [--out NEW_DIR] [--lang zh|en]   Review tool descriptions and schemas
  render REPORT.json --out FILE.html [--before BASE.json] [--en] [--anonymous]
  consistency FILE.json|- [--lang zh|en] [--json]  Compare exact fields and number precision
  channels [RESULT.json]                  Compare result text and structuredContent
  history [--json]                        List managed runs
  report --run-id ID [--fix]              Print a saved report
  report --dir DIR [--fix]                Print a report from a custom output directory

Specialized workflows
  handoff pack|restore|report|replay ...  Offline schema exchange
  service URL --out NEW_DIR ...           Python client checks, discovery by default
  service-demo --out NEW_DIR ...          Local synthetic client checks
  verify [DIR]                            Replay existing generated copper cases locally
  generate --out NEW_DIR --count 24 --use-subscription
  harness codex --out NEW_DIR --use-subscription
Generate and harness codex can consume subscription usage. Questions and route use a local model.
See docs/cli.md for evidence, permissions and exit codes.`

const here = fileURLToPath(new URL('./',import.meta.url))
const path = name => join(here,name)
const root = resolve(process.env.MCPTEST_HOME || join(homedir(),'.local','share','mcptest','runs'))
const python = process.env.MCPTEST_PYTHON || (process.platform==='win32'?'python':'python3')
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const systemEnv = keys => Object.fromEntries([...keys,'SYSTEMROOT','WINDIR','COMSPEC','PATHEXT'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
const cleanEnv = () => systemEnv(['PATH','HOME','USERPROFILE','LANG','TMPDIR','TEMP','TMP'])
const encode = data => JSON.stringify(data,null,2)+'\n'
const write = (file,data) => writeFileSync(file,typeof data==='string'?data:encode(data),{flag:'wx',mode:0o600})
function check(ok,message='Invalid command or options. See node mcptest.mjs --help.') {
  if(!ok) throw new PlanError(message)
}
function read(file,max=2*1024*1024) {
  const info=lstatSync(file)
  check(info.isFile() && info.size<=max,'Expected a regular file within the size limit.')
  return readFileSync(file,'utf8')
}
function parsed(args,strings=[],flags=[]) {
  const options=Object.fromEntries([...strings,...flags].map(key=>[key,{type:flags.includes(key)?'boolean':'string'}]))
  const {values,tokens}=parseArgs({args,options,tokens:true})
  check(tokens.length===Object.keys(values).length && !Object.values(values).includes(''))
  return values
}
function loadPlan(file) {
  check(file,'Supply --config PLAN.json.')
  const plan=JSON.parse(read(file))
  validate(plan)
  return plan
}
function folder(out,id) {
  if (!out) mkdirSync(root,{recursive:true,mode:0o700})
  const dir=out?resolve(out):join(root,id)
  mkdirSync(dir,{mode:0o700})
  return dir
}
function dispatch(file,args,env=process.env,exe=process.execPath) {
  const child=spawnSync(exe,[path(file),...args],{stdio:'inherit',env})
  check(!child.error,'Could not launch the selected adapter. Run doctor.')
  return child.status ?? 1
}
function installed(program) {
  const ext=process.platform==='win32'?['','.exe','.cmd']:['']
  return (process.env.PATH||'').split(delimiter).filter(Boolean).some(dir=>
    ext.some(suffix=>{try{return statSync(join(dir,program+suffix)).isFile()}catch{return false}}))
}
function doctor(json) {
  const probe=spawnSync(python,['-I','-c','import sys,importlib.metadata as m; print(".".join(map(str,sys.version_info[:3]))); print(m.version("mcp"))'],{encoding:'utf8',timeout:5000,env:cleanEnv()})
  const [version,sdk]=(probe.stdout||'').trim().split('\n')
  const info={node:process.version,os:process.platform,arch:process.arch,offline:Number(process.versions.node.split('.')[0])>=22,
    python:version||null,pythonMcp:sdk||null,codex:installed('codex'),claude:installed('claude')}
  if(json) console.log(encode(info).trim())
  else {
    console.log('Node',info.node,info.os,info.arch,info.offline?'· offline ready':'· Node 22+ required')
    console.log('Python',info.python||'not found','· MCP SDK',info.pythonMcp||'not found','· service needs Python 3.11+')
    for(const cli of ['codex','claude']) console.log(cli,info[cli]?'found on PATH':'optional, not found')
    console.log('Adapters: direct (Node), sdk (Python MCP), codex (app-server), claude (scripted CLI).')
  }
  return info.offline?0:2
}
function engine(action,args) {
  const stop=args.indexOf('--')
  const before=stop<0?[...args]:args.slice(0,stop)
  const child=stop<0?[]:args.slice(stop)
  check(!before.some(a=>/^--(demo|call)(=|$)/.test(a)),'Use demo or call explicitly.')
  let plan
  if(before.includes('--config')) {
    const index=before.indexOf('--config')
    check(!child.length && action!=='diff')
    plan=loadPlan(before[index+1])
    before.splice(index,2,plan.endpoint)
  }
  if(action==='call') {
    const index=before.indexOf('--tool')
    check(index!==-1 && before[index+1] && !before[index+1].startsWith('-'),'Use --tool NAME to authorize a single invocation.')
    before[index]='--call'
  }
  const strings=['protocol','timeout','call','args','args-env','contains','token-env','header-env','transport','out']
  const {values}=parseArgs({args:before,allowPositionals:true,options:{
    ...Object.fromEntries(strings.map(k=>[k,{type:'string'}])),
    json:{type:'boolean'},help:{type:'boolean',short:'h'}
  }})
  if(plan?.version===2&&['inspect','analyze'].includes(action)&&!values.protocol)before.push('--protocol',plan.binding.protocol)
  if(plan && action==='call') {
    check(plan.version===1,'Use run or test for bound plans.')
    const args = JSON.parse(values['args-env']?process.env[values['args-env']]:values.args??'{}')
    check(plan.cases.some(c=>c.tool===values.call && isDeepStrictEqual(c.args,args)),'Use an exact authorized call from the supplied plan.')
  }
  if(values.out) {
    const suffixes=['json','md']
    if(['inspect','analyze','diff'].includes(action)) suffixes.push('Fix.md')
    check(suffixes.every(ext=>!existsSync(values.out+'.'+ext)),'Choose an unused output prefix.')
  }
  const prefix=action==='diff'?['diff']:['inspect','analyze'].includes(action)?['inspect']:[]
  return dispatch('engine/cli.mjs',[...prefix,...before,...child])
}

async function retest([a,b,...args]) {
  const opts=parsed(args,['out'],['json','en'])
  check(a && b,'Supply two business reports, oldest first.')
  const model=await import('./web/retest/model.mjs')
  let data
  try {
    data=model.compare(model.read(read(a)),model.read(read(b)))
  } catch(e) {
    throw new PlanError(({SAME_RUN:'Choose distinct runs.',ORDER:'Use the earlier report first.',PLAN:'Reports must use the same plan.'})[e.message] || 'Supply complete mcp-business/1 reports up to 2 MB each.')
  }
  const summary={cases:data.rows.length,failed:0,regressions:0,recovered:0,definitionsChanged:0}
  for(const row of data.rows) {
    if(row.status==='FAIL')summary.failed++
    if(row.regression)summary.regressions++
    if(row.recovery)summary.recovered++
    if(row.changed)summary.definitionsChanged++
  }
  const report=model.brief(data,opts.en)
  if(opts.out)write(opts.out,report)
  if(opts.json)console.log(JSON.stringify(summary))
  else console.log(report)
  return summary.failed ? 1 : 0
}

async function business(action,args) {
  const opts=parsed(args,['config','out','baseline','token-env'])
  const plan=loadPlan(opts.config)
  const previous=opts.baseline?JSON.parse(read(opts.baseline)):undefined
  if(opts.baseline) baseline(previous,plan)
  const token=opts['token-env']?process.env[opts['token-env']]:undefined
  if(opts['token-env']) check(token && /^[!-~]+$/.test(token),'Missing or invalid bearer token.')
  const id=randomUUID()
  const dir=folder(opts.out,id)
  console.log('Reports',dir)
  let analysis
  if(action==='test') {
    analysis=await inspect({protocol:plan.binding?.protocol,url:new URL(plan.endpoint),token,timeout:plan.timeoutMs})
    write(join(dir,'catalog.json'),analysis)
    write(join(dir,'catalog.md'),render(analysis))
    write(join(dir,'catalog.Fix.md'),render(analysis,true))
    console.log('Discovery',analysis.tools.length,'tools ·',analysis.ok?'PASS':'FAIL')
  }
  const result=await run(plan,{token,previous})
  write(join(dir,'report.json'),result)
  const notice=analysis && !analysis.ok?'# FAIL · 检查工具目录与协议\n\n查看 [目录诊断](catalog.md) 和 [目录修复建议](catalog.Fix.md)。下方为独立业务调用的结果。\n\n':''
  write(join(dir,'report.md'),notice+markdown(result))
  write(join(dir,'Fix.md'),notice+markdown(result,true))
  write(join(dir,'events.jsonl'),result.steps.map(s=>JSON.stringify({runId:result.runId,...s})).join('\n')+'\n')
  const ok=result.ok && (analysis?.ok??true)
  write(join(dir,'summary.json'),{id:result.runId,kind:action,started:result.startedAt,ok})
  console.log(notice+markdown(result))
  console.log('Run ID',result.runId)
  return ok?0:1
}

async function demo(args) {
  const opts=parsed(args,['out'])
  const id=randomUUID(), started=new Date().toISOString(), dir=folder(opts.out,id)
  console.log('Reports',dir)
  const catalog=await inspect({command:[process.execPath,path('acceptance/server.mjs')]})
  write(join(dir,'catalog.json'),catalog)
  write(join(dir,'catalog.md'),render(catalog))
  const reports=[]
  for(const phase of ['normal','faulty','restored']) {
    const sub=await execute(dir,phase==='faulty')
    const r=await rebuild(sub)
    reports.push(r)
    console.log(phase,r.metrics.passed+'/'+r.metrics.executed,r.findings.length,'findings')
  }
  const verify=spawnSync(process.execPath,[path('generation/verify.mjs'),path('generation/copper')],{env:cleanEnv(),encoding:'utf8',timeout:30000})
  const generated=verify.status===0?JSON.parse(verify.stdout):null
  write(join(dir,'verification.json'),generated??{error:'Could not replay the saved generated cases.'})
  const expected=['UNIT','SCHEMA','TOOL_EXECUTION','TIMEOUT','MISSING_DATA','DESCRIPTION']
  const [before,faulty,after]=reports
  const found=faulty.findings.map(x=>x.code)
  const clean=r=>!r.findings.length && !r.protocol.some(x=>x.status==='FAIL') && r.metrics.passed===r.metrics.executed
  const ok=!!(catalog.ok && catalog.tools.length===8 && generated?.cases>=20 && clean(before) && clean(after)
    && found.length===expected.length && expected.every(x=>found.includes(x)))
  const summary={id,kind:'demo',started,ok}
  const lines=['# MCP Server Test · 离线演示','',id,'',
    '合成铜市场 · '+catalog.tools.length+' 个工具 · '+(ok?'通过':'失败'),'',
    '| 阶段 | 通过 | 发现问题 | 报告 |','| --- | ---: | ---: | --- |']
  reports.forEach((r,i)=>lines.push('| '+['正常','注入故障','恢复'][i]+' | '+r.metrics.passed+'/'+r.metrics.executed+' | '+r.findings.length+' | [证据]('+r.run.id+'/report.md) |'))
  lines.push('','[工具目录](catalog.md) · [故障修复建议]('+faulty.run.id+'/Fix.md)','',
    generated?'本地复跑 '+generated.cases+' 条历史生成用例，共调用 '+generated.calls+' 次工具。':'历史用例复跑失败。',
    '本次使用仓库内的固定用例和合成服务，无模型请求。','')
  write(join(dir,'report.md'),lines.join('\n'))
  for (const name of ['Fix.md','events.jsonl']) write(join(dir,name),read(join(dir,faulty.run.id,name)))
  write(join(dir,'report.json'),{...summary,generated,found,runs:reports.map(r=>r.run.id)})
  write(join(dir,'summary.json'),summary)
  console.log(lines.join('\n'))
  return ok?0:1
}

function managed() {
  if(!existsSync(root)) return []
  const rows=[]
  for(const file of readdirSync(root,{withFileTypes:true})) {
    if(!file.isDirectory() || !uuid.test(file.name)) continue
    try {
      const dir=join(root,file.name)
      const {id,started,kind,ok}=JSON.parse(read(join(dir,'summary.json'),4096))
      if(uuid.test(id) && ['test','run','demo'].includes(kind) && typeof ok==='boolean' && Number.isFinite(Date.parse(started))) {
        rows.push({dir,id,started:new Date(started).toISOString(),kind,ok})
      }
    } catch { /* Ignore incomplete outputs. */ }
  }
  return rows.sort((a,b)=>b.started.localeCompare(a.started))
}

function saved(action,args) {
  if(action==='history') {
    const opts=parsed(args,[],['json'])
    const rows=managed().map(({dir,...row})=>row)
    if(opts.json) console.log(encode(rows).trim())
    else if(rows.length) for(const row of rows) console.log(row.id,row.started,row.kind,row.ok?'PASS':'FAIL')
    else console.log('No managed runs. Start with node mcptest.mjs demo.')
    return 0
  }
  const opts=parsed(args,['run-id','dir'],['fix'])
  check(!!opts.dir!==!!opts['run-id'])
  const dir=opts.dir||managed().find(x=>x.id===opts['run-id'])?.dir
  check(dir,'Unknown run ID. For custom output paths use report --dir DIR.')
  process.stdout.write(read(join(dir,opts.fix?'Fix.md':'report.md'),16*1024*1024))
  return 0
}

function subscription(action,args) {
  const opts=parsed(args,action==='generate'?['out','count']:['out'],['use-subscription'])
  check(opts['use-subscription'] && opts.out,'This requests real model turns. Specify --use-subscription and --out NEW_DIR.')
  const count=opts.count??'24'
  check(/^(?:[23][0-9]|40)$/.test(count),'Set --count to 20–40.')
  const out=resolve(opts.out)
  check(!existsSync(out),'Select an unused output directory.')
  const env=systemEnv(['HOME','USERPROFILE','PATH','LANG','TMPDIR','TEMP','TMP','CODEX_HOME'])
  const login=spawnSync('codex',['login','status'],{env,encoding:'utf8',timeout:10000})
  check(login.status===0 && /Logged in using ChatGPT/i.test(login.stdout+login.stderr),'ChatGPT subscription sign-in required.')
  if(action==='generate') {
    const status=dispatch('generation/generate.mjs',[out,count],env)
    return status||dispatch('generation/verify.mjs',[out],cleanEnv())
  }
  mkdirSync(out,{mode:0o700})
  return dispatch('harness/codex.mjs',[out],env)
}

async function main([action,...args]) {
  if(!action || ['help','-h','--help'].includes(action) || (!['questions','route','client','trial','consistency'].includes(action) && args.length===1 && ['--help','-h'].includes(args[0]))) {
    console.log(help)
    return 0
  }
  switch(action) {
    case 'doctor':return doctor(parsed(args,[],['json']).json)
    case 'demo':return demo(args)
    case 'render':{
      const opts=parsed(args.slice(1),['out','before'],['en','anonymous'])
      if(opts.before)opts.before=JSON.parse(read(opts.before))
      check(args[0] && opts.out?.endsWith('.html'),'Use render REPORT.json --out NEW_FILE.html')
      const {html}=await import('./web/business/report.mjs')
      write(opts.out,html(JSON.parse(read(args[0])),opts))
      return 0
    }
    case 'repair':return dispatch('repair/cli.mjs',args,cleanEnv())
    case 'quality':return dispatch('case_quality/cli.mjs',args,cleanEnv())
    case 'matrix':return dispatch('matrix/cli.mjs',args,cleanEnv())
    case 'parity':return dispatch('parity/cli.mjs',args,cleanEnv())
    case 'share':return dispatch('client_pack/cli.mjs',args,cleanEnv())
    case 'trial':return dispatch('agent_trial/cli.mjs',args,cleanEnv())
    case 'client':return dispatch('raw_client/cli.mjs',args,cleanEnv())
    case 'questions':return dispatch('case_writer/cli.mjs',args,cleanEnv())
    case 'route':return dispatch('selection/cli.mjs',args,cleanEnv())
    case 'review':return dispatch('catalog_review/cli.mjs',args,cleanEnv())
    case 'trend':return dispatch('regression/cli.mjs',args,cleanEnv())
    case 'consistency':return dispatch('consistency/cli.mjs',args,cleanEnv())
    case 'channels':return dispatch('channels/cli.mjs',args,cleanEnv())
    case 'monitor':{
      const opts=parsed(args,['config','count','interval','max-calls','out','token-env','allow-endpoint'])
      const env=cleanEnv()
      if(opts['token-env']){
        const key=opts['token-env']
        check(/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(key)&&process.env[key],'Provide the named token variable.')
        env.MCP_MONITOR_TOKEN=process.env[key]
        opts['token-env']='MCP_MONITOR_TOKEN'
      }
      return dispatch('monitor/watch.mjs',Object.entries(opts).map(([key,value])=>'--'+key+'='+value),env)
    }
    case 'design':return dispatch('design/cli.mjs',args,cleanEnv())
    case 'retest':return retest(args)
    case 'test':case 'run':return business(action,args)
    case 'history':case 'report':return saved(action,args)
    case 'validate':{
      const plan=loadPlan(parsed(args,['config']).config)
      console.log('Valid plan ·',plan.cases.length,'cases ·',plan.allowedTools.length,'authorized tools')
      return 0
    }
    case 'connect':case 'check':case 'call':case 'inspect':case 'analyze':case 'diff':return engine(action,args)
    case 'handoff':return dispatch('onboarding/cli.mjs',args,cleanEnv())
    case 'verify':{
      check(args.length<=1)
      return dispatch('generation/verify.mjs',[args[0]??path('generation/copper')],cleanEnv())
    }
    case 'service':case 'service-demo':{
      const env=cleanEnv()
      if(action==='service' && process.env.MCP_TOKEN!==undefined) env.MCP_TOKEN=process.env.MCP_TOKEN
      return dispatch(action==='service'?'service/check.py':'service/demo.py',args,env,python)
    }
    case 'generate':return subscription(action,args)
    case 'harness':{
      if(args[0]==='list') return doctor(parsed(args.slice(1),[],['json']).json)
      check(args[0]==='codex')
      return subscription(action,args.slice(1))
    }
    default:throw new PlanError('Unknown command. See node mcptest.mjs --help.')
  }
}

main(process.argv.slice(2)).then(status=>{process.exitCode=status}).catch(error=>{
  console.error(error instanceof PlanError?error.message:'Check arguments, input files and permissions. Choose an unused output path.')
  process.exitCode=2
})
