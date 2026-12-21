#!/usr/bin/env node
import {createInterface} from 'node:readline/promises'
import {parseArgs} from 'node:util'
import {openSync,writeFileSync,closeSync} from 'node:fs'
import {parse,read} from '../consent_review/review.mjs'
import {openBridge,review} from './bridge.mjs'
import {check,Failure} from '../engine/transport.mjs'

const usage=`node page_bridge/cli.mjs start PLAN --pages MAX --layout flat|paged --delivery checks|values --report NEW_FILE
node page_bridge/cli.mjs review PLAN --endpoint URL --pages MAX --layout flat|paged --delivery checks|values
node page_bridge/cli.mjs serve PLAN --endpoint URL --pages MAX --layout flat|paged --delivery checks|values --approve HASH --report NEW_FILE
Only use a trusted, read-only test endpoint and a trusted client. Keep the temporary address private.
The client receives tool descriptions and schemas. With values it also receives upstream results.`
async function main(){
  if(process.argv.length===2||process.argv[2]==='--help')return console.log(usage)
  const names=['endpoint','pages','layout','delivery','approve','report']
  const {values:v,positionals:p,tokens}=parseArgs({allowPositionals:true,tokens:true,
    options:Object.fromEntries(names.map(name=>[name,{type:'string'}]))})
  check(p.length===2&&['review','serve','start'].includes(p[0])&&tokens.filter(t=>t.kind==='option').length===Object.keys(v).length,'USAGE')
  const raw=read(p[1])
  check(Buffer.byteLength(raw)<=256*1024,'PLAN_SIZE')
  const plan=parse(raw)
  const interactive=p[0]==='start'
  if(interactive)check(process.stdin.isTTY&&process.stderr.isTTY&&!('endpoint' in v)&&!('approve' in v)&&v.report,'INTERACTIVE_REQUIRED')
  const options={endpoint:interactive?plan.endpoint:v.endpoint,pages:Number(v.pages),layout:v.layout,delivery:v.delivery}
  const scope=review(plan,options)
  if(p[0]==='review'){
    check(!('approve' in v)&&!('report' in v),'USAGE')
    console.log(JSON.stringify({...scope,tools:plan.allowedTools,endpoint:plan.endpoint},null,2))
    console.error('Review the plan file, exact arguments, destination, request limits and delivery before approving.')
    return
  }
  check(!process.env.NODE_TLS_REJECT_UNAUTHORIZED,'TLS')
  if(interactive){
    console.error(JSON.stringify({endpoint:plan.endpoint,cases:plan.cases.map(c=>({tool:c.tool,args:c.args})),
      bearer:Boolean(process.env.MCP_BRIDGE_TOKEN),delivery:scope.delivery,maxPosts:scope.maxPosts,layout:scope.layout,
      seconds:scope.budgetMs/1000,report:v.report},null,2).replace(/[\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,'?'))
    console.error('检查地址、参数和请求额度。客户端将获得工具说明和输入定义。')
    if(scope.delivery==='values')console.error('原始结果将发送给客户端及其模型服务。Raw results go to the client and its model provider.')
    if(process.env.MCP_BRIDGE_TOKEN)console.error('将向以上地址发送 MCP_BRIDGE_TOKEN。The endpoint receives your bearer token.')
    const rl=createInterface({input:process.stdin,output:process.stderr})
    const challenge=scope.approval.slice(0,8)
    try{
      const answer=await rl.question('确认只读测试 / Approve read-only run · '+challenge+' > ')
      check(answer===challenge,'CANCELLED')
      v.approve=scope.approval
    }finally{rl.close();process.stdin.pause()}
  }
  check(v.approve===scope.approval&&v.report,'APPROVAL')
  const fd=openSync(v.report,'wx',0o600)
  try{
    const bridge=await openBridge(plan,{...options,approval:v.approve,token:process.env.MCP_BRIDGE_TOKEN})
    const stop=()=>bridge.close()
    process.once('SIGINT',stop)
    process.once('SIGTERM',stop)
    console.log(bridge.url)
    console.error('Private loopback URL. Ctrl+C to end and save. Automatic expiry within '+Math.ceil(scope.budgetMs/1000)+' seconds.')
    const report=await bridge.done
    writeFileSync(fd,JSON.stringify(report,null,2)+'\n')
    console.error(report.passed+'/'+report.maxCalls+' passed · '+report.requests+' upstream POST · '+report.refusals+' refused')
    if(!report.completed)process.exitCode=1
  }finally{closeSync(fd)}
}
main().catch(e=>{
  const code=e instanceof Failure&&/^[A-Z_]{2,40}$/.test(e.message)?e.message:e.code==='EEXIST'?'REPORT_EXISTS':'INPUT_OR_CONNECTION'
  console.error(code+' · See --help')
  process.exitCode=2
})
