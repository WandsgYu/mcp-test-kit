// Public synthetic fixture only. No operator inputs, credentials, endpoint or plan switches.
import {onWorker} from '../cross_ci/policy.mjs'
import {spawn,execFile} from 'node:child_process'
import {promisify,isDeepStrictEqual as same} from 'node:util'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {release,tmpdir} from 'node:os'
import {delimiter,dirname,join} from 'node:path'
import {createInterface} from 'node:readline'
import {pathToFileURL} from 'node:url'
import {check,Failure} from '../engine/transport.mjs'
import {listen} from '../model_clients/relay.mjs'
import {approve,controller,guard} from '../raw_client/guard.mjs'
import {isolate,launch} from '../raw_client/isolate.mjs'

const root=join(import.meta.dirname,'..')
const endpoint='https://mcpservertest.com/mcp'
const hash='6d9e8ccc5fbb69374cdae9690f8bf1c25b4adb79ed6eaa70cd4b8b9f78c33047'
const exec=promisify(execFile)
const mac=process.platform==='darwin'
const fixedRepo='WandsgYu/mcp-test-kit'
const clients={pi:'1.10.0',workbuddy:'2.191.3'}

export async function fixedPlan(){
  const plan=JSON.parse(await readFile(join(root,'monitor/example/plan.json'),'utf8'))
  check(approve(plan,endpoint)===hash,'PLAN_HASH')
  return plan
}
export const bridgeHost=env=>onRunner(env)&&env.GITHUB_WORKFLOW==='Local page bridge'
export const pulseHost=env=>onRunner(env)&&env.GITHUB_WORKFLOW==='Direct client probe'
export const inventoryHost=env=>onRunner(env)&&env.GITHUB_WORKFLOW==='Inventory channel audit'
export const hosted=env=>onRunner(env)&&env.GITHUB_WORKFLOW==='Public build client regression'
function onRunner(env){
  return env.GITHUB_ACTIONS==='true'&&env.RUNNER_ENVIRONMENT==='github-hosted'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&
    env.GITHUB_REF==='refs/heads/main'&&env.GITHUB_REPOSITORY===fixedRepo
}

// Hosted macOS Pi 1.10.0 exits with SIGSEGV even on --version under sandbox-exec.
// Only the fixed public workflow uses fresh temp homes on ephemeral workers.
// Local rehearsals and the customer CLI always keep the macOS sandbox.
// Configuration and workspace are fresh and CLI processes receive an explicit environment.
export async function session(sandboxed,client,ports,remaining,fn){
  if(sandboxed)return isolate(client,ports,remaining,fn)
  check((hosted(process.env)||inventoryHost(process.env)||pulseHost(process.env)||bridgeHost(process.env)||onWorker(process.env))&&['win32','linux','darwin'].includes(process.platform),'HOSTED_ONLY')
  const home=await mkdtemp(join(tmpdir(),'build-cli-'))
  const cwd=join(home,'empty'),pi=client==='pi',config=join(home,pi?'.pi/agent':'.codebuddy')
  const entry=join(root,'client_lab/node_modules',pi?'@earendil-works/pi-coding-agent/dist/bundle/cli.js':'@tencent-ai/codebuddy-code/bin/codebuddy')
  const env={HOME:home,USERPROFILE:home,TMPDIR:home,TMP:home,TEMP:home,PI_CODING_AGENT_DIR:config,PI_OFFLINE:'1',
    CODEBUDDY_CONFIG_DIR:config,DISABLE_TELEMETRY:'1',DISABLE_AUTOUPDATER:'1',CODEBUDDY_CODE_ISOLATE_CUSTOM_MODEL_SUBAGENTS:'1'}
  const dirs=[dirname(process.execPath)]
  if(process.platform==='win32'){
    for(const k of ['SYSTEMROOT','WINDIR','COMSPEC','PATHEXT'])if(process.env[k])env[k]=process.env[k]
    dirs.push(join(env.SYSTEMROOT,'System32'))
    env.APPDATA=env.LOCALAPPDATA=home
  }else dirs.push('/usr/bin','/bin')
  env.PATH=dirs.join(delimiter)
  async function cli(...args){
    const proc=exec(process.execPath,[entry,...args],{env,cwd,timeout:remaining(),killSignal:'SIGKILL',maxBuffer:16*1024*1024})
    proc.child.stdin.end()
    return (await proc).stdout.trim()
  }
  try{
    await mkdir(cwd)
    await mkdir(config,{recursive:true})
    const version=await cli('--version')
    check(version===clients[client],'CLIENT_VERSION')
    return await fn({version,cli,write:(key,data)=>writeFile(join(config,key),JSON.stringify(data),{flag:'wx',mode:0o600})})
  }finally{await rm(home,{recursive:true,force:true,maxRetries:5,retryDelay:200})}
}

export function chunks(res,delta){
  res.writeHead(200,{'Content-Type':'text/event-stream'})
  for(const [i,d] of [{role:'assistant'},delta,{}].entries()){
    const finish_reason=i===2?(delta.tool_calls?'tool_calls':'stop'):null
    const data={id:'chatcmpl-local',object:'chat.completion.chunk',created:1,model:'scripted',choices:[{index:0,delta:d,finish_reason}]}
    res.write('data: '+JSON.stringify(data)+'\n\n')
  }
  res.end('data: [DONE]\n\n')
}

// Publish only the three fixed synthetic measurements. Never emit raw model messages.
export function measure(id,value){
  if(id==='C01'&&['毫秒','秒'].includes(value?.unit))return value.unit
  if(id==='C02'&&[860,'860'].includes(value?.value))return value.value
  if(id==='C03'&&Array.isArray(value?.durations))return value.durations.length
  return null
}
function returned(client,content){
  try{
    const body=JSON.parse(content)
    if(client==='pi')return body
    const texts=body.filter(x=>x.type==='text')
    return texts.length===1?JSON.parse(texts[0].text):null
  }catch{return null}
}

export function compare(report){
  const rows=report.results
  const passed=rows.filter(r=>r.attempted&&r.visible&&r.code==='OK'&&r.server?.code==='OK'&&
    r.client?.code==='OK'&&r.upstreamValue!=null&&r.upstreamValue===r.clientValue).length
  const attempts=rows.filter(r=>r.attempted).length
  const complete=report.completed&&!report.error&&report.version===clients[report.client]&&report.format==='public-build-clients/1'&&report.planHash===hash&&
    report.driver==='scripted-local-sse'&&report.inference===false&&report.protocol==='2025-11-25'&&
    ['paged','merged'].includes(report.layout)&&same(report.upstreamPages,[4,4])&&
    same(report.presentedPages,report.layout==='paged'?[4,4]:[8])&&
    same(rows.map(r=>r.id),['C01','C02','C03'])&&report.requests===4+attempts*3&&report.scans.length===1+attempts&&
    report.scans.every(x=>x.pages===2&&x.tools===8&&x.code==='OK')
  const all=complete&&passed===3&&report.firstTurnTools===8&&report.clientPages===(report.layout==='paged'?2:1)
  const known=complete&&passed===2&&report.client==='workbuddy'&&report.layout==='paged'&&report.clientPages===1&&
    report.firstTurnTools===4&&rows[2].code==='NOT_VISIBLE'&&!rows[2].attempted&&rows[2].visible===false
  return {passed,ok:!!all,comparison:all?'ALL_PASS':known?'KNOWN_PAGE_GAP':'REGRESSION'}
}

async function exercise(client,layout,approved,localUrl){
  const started=performance.now()
  const sandboxed=mac&&(!!localUrl||client!=='pi')
  const plan=structuredClone(approved)
  if(localUrl)plan.endpoint=localUrl
  const report={format:'public-build-clients/1',origin:localUrl?'local-fixture':'public-https',planHash:hash,
    client,layout,proxy:'loopback-streamable-http',driver:'scripted-local-sse',inference:false,
    isolation:sandboxed?'sandbox-exec':'hosted-temp-home',startedAt:new Date().toISOString(),os:process.platform,release:release(),
    arch:process.arch,node:process.version,completed:false,clientPages:0,firstTurnTools:null,requests:0,scans:[],
    results:plan.cases.map(c=>({id:c.id,tool:c.tool,visible:null,attempted:false,code:'BLOCKED'}))}
  const remaining=()=>{
    const left=Math.floor(plan.budgetMs-(performance.now()-started))
    check(left>0,'BUDGET')
    return left
  }
  let gate,mcp,model,state,failure,active=false,pending
  function safe(handler){
    return async(body,res)=>{
      try{
        check(state&&active&&!failure&&!model.failure&&!mcp.failure,'SESSION')
        remaining()
        await handler(body,res)
      }catch(e){
        failure??=e instanceof Failure?e.message:'RELAY'
        if(!res.headersSent)res.writeHead(400)
        res.end()
      }
    }
  }
  const mcpPath='/'+randomUUID()+'/mcp',modelPath='/'+randomUUID()+'/v1'
  try{
    mcp=await listen(mcpPath,safe(async(body,res)=>{
      const result=await state.mcp(body)
      if(result===undefined)return res.writeHead(202).end()
      res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({jsonrpc:'2.0',id:body.id,result}))
    }))
    model=await listen(modelPath+'/chat/completions',safe((body,res)=>{
      const last=body.messages.filter(m=>m.role==='tool').at(-1)
      const next=state.next(body)
      report.firstTurnTools??=new Set(body.tools.map(t=>t.function?.name).filter(n=>n?.startsWith('mcp__lab__'))).size
      if(pending){
        pending.clientValue=measure(pending.id,returned(client,last.content))
        pending=undefined
      }
      chunks(res,next)
    }))
    await session(sandboxed,client,[mcp.port,model.port],remaining,async sandbox=>{
      report.version=sandbox.version
      active=true
      gate=guard(plan,undefined,()=>{
        check(active&&!failure&&!model.failure&&!mcp.failure,'SESSION')
        check(report.requests<13,'REQUEST_LIMIT')
        return remaining()
      },report)
      const pages=await gate.open()
      report.upstreamPages=pages.map(p=>p.length)
      check(pages.length===2&&pages.every(p=>p.length===4),'PAGINATION_CHANGED')
      const offered=layout==='paged'?pages:[pages.flat()]
      report.presentedPages=offered.map(p=>p.length)
      state=controller(client,plan,report,{async call(c,row){
        const response=await gate.call(c,row)
        const data=response.structuredContent??returned('pi',response.content.find(x=>x.type==='text')?.text)
        row.upstreamValue=measure(c.id,data)
        pending=row
        return response
      }},offered)
      try{
        await launch(client,sandbox,mcp.url+mcpPath,model.url+modelPath,plan.cases.length+2)
        check(state.finished&&!failure&&!model.failure&&!mcp.failure,'INCOMPLETE')
        report.completed=true
      }finally{active=false}
    })
  }catch(e){
    report.error=failure??(e instanceof Failure?e.message:e.killed?'BUDGET':'CLIENT_OR_GATEWAY')
  }finally{
    active=false
    model?.dispose()
    mcp?.dispose()
    if(gate&&await gate.close())report.warning='SESSION_CLOSE'
    report.durationMs=Math.round(performance.now()-started)
  }
  return {...report,...compare(report)}
}
async function suite(plan,localUrl){
  for(const client of Object.keys(clients))for(const layout of ['paged','merged']){
    const row=await exercise(client,layout,plan,localUrl)
    console.log(JSON.stringify(row))
    if(row.comparison==='REGRESSION')process.exitCode=1
  }
}
function preflight(){
  check(process.argv.length===2&&process.versions.node.split('.')[0]==='24','NODE_24_NO_OPTIONS')
  check(!process.env.NODE_TLS_REJECT_UNAUTHORIZED&&!process.env.NODE_USE_ENV_PROXY&&!process.env.NODE_EXTRA_CA_CERTS,'DEFAULT_TLS')
}
export async function rehearse(){
  preflight()
  check(mac,'MAC_REHEARSAL_ONLY')
  const plan=await fixedPlan()
  const fixture=spawn(process.execPath,[join(root,'acceptance/server.mjs'),'--port','0'],{env:{},stdio:['ignore','pipe','ignore']})
  try{
    const lines=createInterface({input:fixture.stdout})
    const [localUrl]=await once(lines,'line',{signal:AbortSignal.timeout(5000)})
    lines.close()
    check(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/.test(localUrl),'LOCAL_FIXTURE')
    await suite(plan,localUrl)
  }finally{fixture.kill()}
}
async function main(){
  preflight()
  check(hosted(process.env),'HOSTED_ONLY')
  await suite(await fixedPlan())
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  main().catch(()=>{console.error('Fixed public workflow, Node 24 and approved plan required.');process.exitCode=2})
}
