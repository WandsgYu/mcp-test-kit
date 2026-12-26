import {approve} from '../raw_client/guard.mjs'
import {parse} from '../consent_review/review.mjs'
import {check} from '../engine/transport.mjs'
import {summarize} from '../matrix/summary.mjs'

export const versions=Object.freeze({codex:'0.179.0',claude:'2.1.353',sdk:'1.30.0',pi:'1.10.0',workbuddy:'2.191.3'})
export const targets=Object.freeze({darwin:'macos-latest',win32:'windows-latest',linux:'ubuntu-latest'})
export const smokeRepo='WandsgYu/mcp-test-kit'
export function onWorker(env) {
 const branch=env.CROSS_DEFAULT_BRANCH
 return env.GITHUB_ACTIONS==='true'&&env.RUNNER_ENVIRONMENT==='github-hosted'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&
  env.GITHUB_WORKFLOW==='MCP client acceptance'&&branch&&env.GITHUB_REF==='refs/heads/'+branch&&
  env.CROSS_SCOPE==='approved-synthetic-only'&&env.GITHUB_RUN_ATTEMPT==='1'&&
  (env.GITHUB_REPOSITORY===smokeRepo?branch==='main'&&env.CROSS_PRIVATE==='false':
    /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(env.GITHUB_REPOSITORY)&&env.CROSS_PRIVATE==='true')
}
export function policy(plan,endpoint,pages){
 const digest=approve(plan,endpoint)
 const url=new URL(endpoint)
 check(url.protocol==='https:'&&!url.port&&!/[?#]/.test(endpoint)&&
   /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(url.hostname)&&
   !/\.(localhost|local|internal|arpa|lan|home|onion|invalid|test|example)$/.test(url.hostname),'HTTPS')
 check(plan.cases.length<=3&&plan.budgetMs===60000&&plan.timeoutMs<=60000,'SCOPE')
 check(plan.allowedTools.every(name=>/^[a-zA-Z0-9_-]{1,54}$/.test(name)),'TOOL_NAME')
 check(Number.isSafeInteger(pages)&&pages>=1&&pages<=20,'PAGES')
 const maxCalls=plan.cases.length
 return {digest,maxCalls,maxPosts:2+pages+maxCalls*(1+pages)}
}
export function authorization(env,fixture){
 check(onWorker(env)&&/^[1-9][0-9]{0,18}$/.test(env.GITHUB_RUN_ID)&&Object.hasOwn(versions,env.STOCK_CLIENT)&&env.CROSS_OS===targets[process.platform],'CONTEXT')
 check(!env.NODE_TLS_REJECT_UNAUTHORIZED&&!env.MCP_TEST_BEARER&&!env.MCP_TOKEN,'CREDENTIALS')
 const smoke=env.GITHUB_REPOSITORY===smokeRepo
 const raw=env.CROSS_PLAN
 check(smoke?!raw&&!env.CROSS_ENDPOINT&&!env.CROSS_DIGEST:typeof raw==='string'&&Buffer.byteLength(raw)<=24000,'INPUT')
 const plan=smoke?fixture:parse(raw)
 const endpoint=smoke?'https://mcpservertest.com/mcp':env.CROSS_ENDPOINT
 const pages=Number(env.CROSS_PAGES)
 const limits=policy(plan,endpoint,pages)
 const expected=smoke?'6d9e8ccc5fbb69374cdae9690f8bf1c25b4adb79ed6eaa70cd4b8b9f78c33047':env.CROSS_DIGEST
 check(limits.digest===expected&&String(limits.maxCalls)===env.CROSS_CASES&&String(pages)===env.CROSS_PAGES&&(!smoke||pages===2),'APPROVAL')
 return {plan,endpoint,smoke,run:env.GITHUB_RUN_ID,client:env.STOCK_CLIENT,...limits}
}
export function project(report,job){
 const {client,plan,digest,maxCalls,maxPosts}=job
 check(report.planHash===digest&&report.client===client&&report.results.length===maxCalls,'BINDING')
 const summary=summarize([report],[client],maxCalls)
 const ok=summary.ok&&!report.warning&&report.version===versions[client]&&report.completed
 check(summary.calls<=maxCalls&&summary.posts<=maxPosts,'USAGE')
 const verdicts=summary.cells.map(([code],i)=>summary.channelIssues.some(x=>x.case===i+1)?'CHANNEL':code)
 return {format:'mcp-hosted/2',run:job.run,digest,os:process.platform,arch:process.arch,client,
   version:report.version===versions[client]?report.version:null,complete:report.completed,ok,
   cleanup:!report.warning,ms:report.durationMs,posts:summary.posts,calls:summary.calls,
   pagesRead:report.clientPages,pages:report.scans[0]?.pages??null,verdicts,
   stage:report.error?(['BUDGET','OUTPUT_SCHEMA','POST_LIMIT','PROTOCOL_CHANGED','TIMEOUT','BINDING','READ_ONLY_HINT','CLIENT_VERSION'].includes(report.error)?report.error:'EXECUTION'):null}
}
