import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {authorization,project,targets,policy,smokeRepo} from './policy.mjs'
import {fixedPlan} from '../runner_ci/run.mjs'

const plan=await fixedPlan()
const env={
 GITHUB_ACTIONS:'true',RUNNER_ENVIRONMENT:'github-hosted',GITHUB_EVENT_NAME:'workflow_dispatch',
 GITHUB_WORKFLOW:'MCP client acceptance',CROSS_DEFAULT_BRANCH:'main',GITHUB_REF:'refs/heads/main',
 CROSS_SCOPE:'approved-synthetic-only',GITHUB_RUN_ATTEMPT:'1',GITHUB_REPOSITORY:'demo/private-acceptance',
 CROSS_PRIVATE:'true',STOCK_CLIENT:'sdk',CROSS_OS:targets[process.platform],CROSS_PAGES:'2',CROSS_CASES:'3',GITHUB_RUN_ID:'17',
 CROSS_PLAN:JSON.stringify(plan),CROSS_ENDPOINT:plan.endpoint,CROSS_DIGEST:policy(plan,plan.endpoint,2).digest
}
test('private dispatch binds branch, environment, worker, endpoint and full plan',()=>{
 const got=authorization(env)
 assert.deepEqual([got.smoke,got.maxPosts,got.maxCalls],[false,13,3])
 for(const key of Object.keys(env)){
   if(key==='GITHUB_REPOSITORY')continue
   assert.throws(()=>authorization({...env,[key]:'unexpected'}),key)
 }
 for(const [key,value] of Object.entries({GITHUB_REPOSITORY:smokeRepo,GITHUB_RUN_ATTEMPT:'2',MCP_TEST_BEARER:'secret',MCP_TOKEN:'secret',NODE_TLS_REJECT_UNAUTHORIZED:'0',
   CROSS_PAGES:'21',CROSS_PLAN:env.CROSS_PLAN.replace('860','870')})){
   assert.throws(()=>authorization({...env,[key]:value}),key)
 }
})
test('public job refuses all external plan parameters',()=>{
 const base={...env,GITHUB_REPOSITORY:smokeRepo,CROSS_PRIVATE:'false'}
 for(const field of ['CROSS_PLAN','CROSS_ENDPOINT','CROSS_DIGEST'])delete base[field]
 assert.equal(authorization(base,plan).smoke,true)
 for(const field of ['CROSS_PLAN','CROSS_ENDPOINT','CROSS_DIGEST'])assert.throws(()=>authorization({...base,[field]:env[field]},plan))
 assert.throws(()=>authorization({...base,CROSS_PAGES:'3'},plan))
})
test('no plaintext URLs, local hosts, extra ports, excessive calls, duplicate keys or imprecise numbers',()=>{
 for(const endpoint of ['https://demo.local/mcp','https://127.0.0.1/mcp','http://localhost/mcp','https://demo.net:8443/mcp','https://demo.net/mcp?x=4']){
   assert.throws(()=>policy({...plan,endpoint},endpoint,2))
 }
 assert.throws(()=>policy({...plan,cases:[...plan.cases,{...plan.cases[0],id:'p4'}]},plan.endpoint,2))
 for(const raw of [env.CROSS_PLAN.replace('{','{"version":2,'),env.CROSS_PLAN.replace('860','860.00000000000000001')]){
   assert.throws(()=>authorization({...env,CROSS_PLAN:raw}))
 }
})
test('project only aggregate fields and fail on hidden tools, failed cleanup or channel drift',()=>{
 const job=authorization(env)
 const report={planHash:env.CROSS_DIGEST,completed:true,ok:true,client:'sdk',version:'1.30.0',durationMs:21,
  clientPages:2,requests:13,scans:[{pages:2}],results:plan.cases.map((c,i)=>({case:i+1,attempted:true,visible:true,
    code:'OK',server:{code:'OK'},client:{code:'OK'},raw:'private-result'}))}
 const row=project(report,job)
 assert.equal(row.ok,true)
 assert.ok(!JSON.stringify(row).includes('private-result'))
 assert.equal(project({...report,warning:'SESSION_CLOSE'},job).ok,false)
 const bad=structuredClone(report)
 bad.results[1].serverText={code:'ASSERTION'}
 assert.equal(project(bad,job).ok,false)
 assert.equal(project(bad,job).verdicts[1],'CHANNEL')
 bad.results[2]={case:3,visible:false,attempted:false,code:'NOT_VISIBLE'}
 assert.equal(project(bad,job).verdicts[2],'HIDDEN')
})
test('public workflow only uses fixed synthetic inputs and manual dispatch',()=>{
 const yaml=readFileSync(new URL('../.github/workflows/cross.yml',import.meta.url),'utf8')
 assert.doesNotMatch(yaml,/pull_request|inputs:|secrets\.|workflow_call/)
 assert.match(yaml,/permissions: \{\}/)
 const result=spawnSync(process.execPath,[fileURLToPath(new URL('run.mjs',import.meta.url))],{env:{},encoding:'utf8'})
 assert.equal(result.status,2)
 assert.equal(result.stdout,'')
})
import {generate,scope,clients,systems,ref} from '../web/ci/workflow.mjs'
const template=readFileSync(new URL('../web/ci/approved.yml',import.meta.url),'utf8').replaceAll('\r\n','\n')
test('private workflow contains only fixed installations, review references and approved selections',()=>{
 const options={os:systems,selected:clients,pages:2,size:3}
 const text=generate(template,options)
 assert.equal(scope(options).jobs,15)
 assert.equal(scope(options).calls,45)
 assert.equal(scope(options).posts,195)
 assert.ok(text.includes('environment: mcp-readonly')&&text.includes('github.event.repository.private == true'))
 assert.ok(text.includes('workflow_dispatch')&&text.includes('permissions: {}'))
 assert.equal(text.split(ref).length,5)
 assert.equal(text.split("CROSS_CASES: '3'").length,3)
 assert.doesNotMatch(text.split('  report:')[1],/secrets\.|CROSS_PLAN:|CROSS_ENDPOINT:/)
 assert.doesNotMatch(text,/pull_request|push:|inputs:|workflow_call|MCP_TEST_BEARER|token:|get_inventory|mcpservertest\.com/)
 for(const selected of [[],['pi','pi'],['sdk\nname: test'],['unknown']])assert.throws(()=>generate(template,{...options,selected}))
 for(const pages of [0,21,'2',NaN])assert.throws(()=>generate(template,{...options,pages}))
})
import {aggregate,markdown} from './summary.mjs'
const convert=()=>readFileSync(new URL('50707930338.jsonl',import.meta.url),'utf8').trim().split('\n').map(t=>({...JSON.parse(t),format:'mcp-hosted/2',run:'50707930338',digest:env.CROSS_DIGEST}))
const spec={size:3,pages:2,selected:clients,os:['darwin','linux','win32'],run:'50707930338'}
test('all recorded verdicts survive aggregation, missing jobs stay visible',()=>{
 const report=aggregate(convert(),spec)
 assert.deepEqual(report.counts,{PASS:42,HIDDEN:3})
 assert.equal(report.ok,false)
 assert.equal(report.received,15)
 assert.equal(report.posts,186)
 assert.ok(!markdown(report).includes(env.CROSS_DIGEST))
 const partial=aggregate(convert().slice(1),spec)
 assert.equal(partial.counts.MISSING,3)
 assert.match(markdown(partial,true),/MISSING means/)
 assert.equal(aggregate(convert().filter(r=>r.client==='codex'),{...spec,selected:['codex']}).ok,true)
})
test('different runs, duplicate uploads, exposed fields, counter drift and changed plans rejected',()=>{
 for(const patch of [{digest:'0'.repeat(64)},{raw:'private'},{run:'33'},{calls:0},{posts:14},{version:'abc'},{ok:false}]){
   const rows=convert()
   Object.assign(rows[0],patch)
   assert.throws(()=>aggregate(rows,spec))
 }
 const rows=convert()
 rows[0]=rows[1]
 assert.throws(()=>aggregate(rows,spec))
})
