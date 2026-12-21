#!/usr/bin/env node
import {parseArgs} from 'node:util'
import {randomUUID} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {release} from 'node:os'
import {lstatSync} from 'node:fs'
import {parse,read} from '../consent_review/review.mjs'
import {listen} from '../model_clients/relay.mjs'
import {check,Failure} from '../engine/transport.mjs'
import {isolate,launch} from './isolate.mjs'
import {approve,guard,controller} from './guard.mjs'

function chunks(res,delta) {
  res.writeHead(200,{'Content-Type':'text/event-stream'})
  for(const [i,d] of [{role:'assistant'},delta,{}].entries()) {
    const finish_reason=i===2?(delta.tool_calls?'tool_calls':'stop'):null
    const data={id:'chatcmpl-local',object:'chat.completion.chunk',created:1,model:'scripted',choices:[{index:0,delta:d,finish_reason}]}
    res.write('data: '+JSON.stringify(data)+'\n\n')
  }
  res.end('data: [DONE]\n\n')
}
export function run(client,plan,options={}) {
  return runWith(isolate,client,plan,options)
}
export async function runWith(startClient,client,plan,{endpoint,token,authorized,beforePost}) {
  check(['pi','workbuddy'].includes(client)&&authorized===true,'AUTHORIZATION')
  plan=structuredClone(plan)
  const planHash=approve(plan,endpoint,token)
  const started=performance.now()
  const report={completed:false,format:'mcp-local-client/1',planHash,protocol:null,startedAt:new Date().toISOString(),client,driver:'scripted',node:process.version,
    os:process.platform,release:release(),arch:process.arch,requests:0,clientPages:0,scans:[],
    results:plan.cases.map((_,i)=>({case:i+1,visible:null,attempted:false,code:'BLOCKED'})),ok:false}
  const remaining=()=>{
    const left=Math.floor(plan.budgetMs-(performance.now()-started))
    check(left>0,'BUDGET')
    return left
  }
  let gate,mcp,model,state,failure,active=false
  const safe=handle=>async(body,res)=>{
    try {
      check(state&&!failure&&active&&!model.failure&&!mcp.failure,'SESSION')
      remaining()
      await handle(body,res)
    } catch(e) {
      failure??=e instanceof Failure?e.message:'RELAY'
      if(!res.headersSent)res.writeHead(400)
      res.end()
    }
  }
  const mcpPath='/'+randomUUID()+'/mcp',modelPath='/'+randomUUID()+'/v1'
  try {
    mcp=await listen(mcpPath,safe(async(body,res)=>{
      const result=await state.mcp(body)
      if(result===undefined)return res.writeHead(202).end()
      res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({jsonrpc:'2.0',id:body.id,result}))
    }))
    model=await listen(modelPath+'/chat/completions',safe((input,res)=>chunks(res,state.next(input))))
    await startClient(client,[mcp.port,model.port],remaining,async sandbox=>{
      report.version=sandbox.version
      active=true
      gate=guard(plan,token,()=>{
        check(active&&!failure&&!model.failure&&!mcp.failure,'SESSION')
        return remaining()
      },report,beforePost)
      const pages=await gate.open()
      state=controller(client,plan,report,gate,pages)
      try {
        await launch(client,sandbox,mcp.url+mcpPath,model.url+modelPath,plan.cases.length+2)
        check(state.finished&&!failure&&!model.failure&&!mcp.failure,'INCOMPLETE')
        report.completed=true
      } finally {active=false}
    })
  } catch(e) {
    report.error=failure??(e instanceof Failure?e.message:e.killed?'BUDGET':'CLIENT_OR_GATEWAY')
    const pending=report.results.find(x=>x.code==='NOT_RETURNED')
    if(pending)pending.code=report.error
  } finally {
    active=false
    model?.dispose()
    mcp?.dispose()
    if(gate&&await gate.close())report.warning='SESSION_CLOSE'
    report.durationMs=Math.round(performance.now()-started)
  }
  report.ok=report.completed===true&&!report.error&&report.results.every(x=>x.code==='OK')
  return report
}

async function main() {
  if(process.argv[2]==='compare')return (await import('./compare-cli.mjs')).compareFiles(process.argv.slice(3))
  const {positionals:p,values:v}=parseArgs({allowPositionals:true,options:{
    'authorize-read-only':{type:'boolean'},endpoint:{type:'string'},'token-stdin':{type:'boolean'},help:{type:'boolean'}
  }})
  if(v.help)return console.log('node raw_client/cli.mjs pi|workbuddy PLAN.json --endpoint EXACT_URL --authorize-read-only [--token-stdin]\nnode raw_client/cli.mjs compare PI.json WB.json [--lang zh|en] [--json]')
  check(p.length===2&&v.endpoint&&v['authorize-read-only']&&lstatSync(p[1]).size<=2097152,'USAGE')
  const plan=parse(read(p[1]))
  let token
  if(v['token-stdin']) {
    check(!process.stdin.isTTY,'TOKEN_PIPE')
    token=''
    for await(const part of process.stdin){token+=part;check(token.length<=4099,'TOKEN')}
    token=token.replace(/\r?\n$/,'')
  }
  const report=await run(p[0],plan,{authorized:true,endpoint:v.endpoint,token})
  console.log(JSON.stringify(report))
  if(!report.ok)process.exitCode=1
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url) {
  main().catch(()=>{console.error('Check the v2 plan, endpoint, read-only authorization and input options. See --help.');process.exitCode=2})
}
