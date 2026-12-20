#!/usr/bin/env node
import {appendFileSync, lstatSync, readFileSync, realpathSync} from 'node:fs'
import {join} from 'node:path'
import {validate} from '../universal/plan.mjs'
import {run} from '../universal/runner.mjs'

function check(ok) {
  if (!ok) throw new Error('REFUSED')
}
function parse(file) {
  const stat=lstatSync(file)
  check(stat.isFile() && stat.size>0 && stat.size<=512*1024)
  const plan=JSON.parse(readFileSync(file,'utf8'))
  const hash=validate(plan)
  check(plan.version===2 && plan.cases.length<=3 && plan.budgetMs<=60000)
  check(new Set(plan.cases.map(c=>c.tool)).size===plan.allowedTools.length)
  const url=new URL(plan.endpoint)
  check(url.protocol==='https:' && url.href===plan.endpoint && !/[?#]/.test(plan.endpoint) &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/i.test(url.hostname) &&
    !/\.(localhost|local|internal|arpa|lan|home|onion)$/i.test(url.hostname))
  return {plan,hash}
}
function locate(workspace,path) {
  check(workspace && typeof path==='string' && path.endsWith('.json'))
  const parts=path.split('/')
  check(parts.length<=20 && parts.every(p=>/^[A-Za-z0-9_.-]+$/.test(p) && p!=='.' && p!=='..'))
  let current=realpathSync(workspace)
  for(const part of parts) {
    current=join(current,part)
    check(!lstatSync(current).isSymbolicLink())
  }
  return current
}
function reviewed(env) {
  check(env.GITHUB_ACTIONS==='true' && env.MCP_EVENT==='workflow_dispatch' && env.GITHUB_EVENT_NAME==='workflow_dispatch')
  check(env.MCP_DEFAULT_BRANCH && env.MCP_REF==='refs/heads/'+env.MCP_DEFAULT_BRANCH && env.GITHUB_REF===env.MCP_REF)
  const token=env.MCP_TEST_BEARER
  check((env.MCP_AUTH_MODE==='none' && !token) ||
    (env.MCP_AUTH_MODE==='bearer' && typeof token==='string' && /^[!-~]{1,8192}$/.test(token)))
  // Read once. The approved object goes directly into the CLI's business runner.
  const {plan,hash}=parse(locate(env.GITHUB_WORKSPACE,env.MCP_PLAN_PATH))
  check(hash===env.MCP_PLAN_SHA256 && plan.endpoint===env.MCP_ALLOWED_ENDPOINT)
  if(token)check(!JSON.stringify(plan).includes(token))
  return {plan,token}
}
const bounded=n=>Number.isSafeInteger(n) && n>=0 && n<=3
function aggregate(report) {
  check(report?.format==='mcp-business/1')
  const {PASS:passed,FAIL:failed,BLOCKED:blocked,ERROR:errors}=report.counts
  const calls=report.calls
  check([passed,failed,blocked,errors,calls].every(bounded))
  const total=passed+failed+blocked+errors
  check(total>=1 && total<=3 && calls<=total && calls>=passed+failed)
  const complete=report.complete===true && blocked+errors===0
  const ok=complete && report.ok===true && passed===total && calls===total
  return {status:ok?'PASS':complete?'FAIL':'INCOMPLETE',passed,failed,blocked,errors,calls}
}
function publish(env,summary) {
  const {status,passed,failed,blocked,errors,calls}=summary
  const message=['## MCP Server Test · '+status,'']
  if (status==='REFUSED') message.push('Check the dispatch branch, authentication mode, endpoint and approved plan digest.')
  else message.push('| Passed | Failed | Blocked | Errors | Calls |','| ---: | ---: | ---: | ---: | ---: |',
    '| '+[passed,failed,blocked,errors,calls].join(' | ')+' |')
  if(env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY,message.join('\n')+'\n')
  if(env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT,Object.entries(summary).map(([k,v])=>k+'='+v).join('\n')+'\n')
  console.log('MCP checks · '+status)
}
async function main() {
  const env=process.env
  check(Number(process.versions.node.split('.')[0])>=22)
  if(process.argv.length===4 && process.argv[2]==='digest') {
    console.log(parse(process.argv[3]).hash)
    return 0
  }
  check(process.argv.length===2)
  let summary
  try {
    const {plan,token}=reviewed(env)
    delete env.MCP_TEST_BEARER
    const result=await run(plan,{token})
    summary=aggregate(result)
  } catch {
    summary={status:'REFUSED'}
  }
  publish(env,summary)
  return summary.status==='PASS'?0:summary.status==='REFUSED'?2:1
}
main().then(code=>{process.exitCode=code}).catch(()=>{
  console.error('MCP check unavailable. Check Node.js, plan file and runner permissions.')
  process.exitCode=2
})
