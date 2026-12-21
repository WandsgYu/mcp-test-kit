import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {appendFileSync,writeFileSync} from 'node:fs'
import {join,delimiter} from 'node:path'
import {tmpdir} from 'node:os'
import {authorization,onWorker,project,versions,smokeRepo} from './policy.mjs'
import {check} from '../engine/transport.mjs'
import {session,fixedPlan} from '../runner_ci/run.mjs'
import {budget} from '../matrix/run.mjs'
import {runNative} from '../matrix/native.mjs'
import {runWith} from '../raw_client/cli.mjs'

const exec=promisify(execFile)
async function driver(client,url,home,cases,remaining){
 const env={PATH:join(process.env.RUNNER_TEMP,'pinned-cli')+delimiter+process.env.PATH,
  HOME:home,USERPROFILE:home,TEMP:home,TMP:home,TMPDIR:home,PYTHONUTF8:'1',CROSS_CI:'synthetic-only'}
 for(const key of ['SYSTEMROOT','WINDIR','COMSPEC','PATHEXT'])if(process.env[key])env[key]=process.env[key]
 if(process.platform==='win32')env.APPDATA=env.LOCALAPPDATA=home
 const timeout=remaining()
 const job=exec('python',['-IB',join(import.meta.dirname,'drive.py')],{env,cwd:home,timeout,maxBuffer:12*1024*1024})
 job.child.stdin.on('error',()=>{})
 job.child.stdin.end(JSON.stringify({client,url,cases,timeout:Math.max(1,timeout-1500)}))
 const {stdout,success}=await job.then(x=>({...x,success:true}),x=>({stdout:x.stdout,success:false}))
 const events=stdout.trim().split('\n').map(JSON.parse)
 check(events[0]?.version===versions[client],'CLIENT_VERSION')
 if(!success&&client==='sdk'&&events.at(-1)?.error==='OutputSchema')return [...events.slice(0,-1),{rejection:'OUTPUT_SCHEMA'}]
 check(success,'EXECUTION')
 return events
}
async function run(){
 const env=process.env
 check(process.argv.length===2&&onWorker(env)&&process.versions.node.startsWith('24.'),'HOSTED')
 const job=authorization(env,env.GITHUB_REPOSITORY===smokeRepo?await fixedPlan():undefined)
 for(const name of ['CROSS_PLAN','CROSS_ENDPOINT','CROSS_DIGEST'])delete env[name]
 const {plan,endpoint,client,maxCalls,maxPosts,smoke}=job
 const meter=budget(maxCalls,maxPosts)
 const opts={endpoint,authorized:true,beforePost:meter.spend}
 const report=['pi','workbuddy'].includes(client)
   ?await runWith(session.bind(null,false),client,plan,opts)
   :await runNative(driver,join(tmpdir(),'matrix-job-'),client,plan,opts)
 const row=project(report,job)
 check(row.calls===meter.usage.calls&&row.posts===meter.usage.posts,'METER')
 const table=['## MCP Server Test · '+client+' · '+row.os,'',
   '| Client version | Pages | Calls | POST | Session |','| --- | --- | --- | --- | --- |',
   '| '+[row.version??'—',row.pagesRead+'/'+(row.pages??'—'),row.calls+'/'+maxCalls,row.posts+'/'+maxPosts,
   row.stage??(row.ok?'PASS':'CHECK')].join(' | ')+' |','',
   '| Case | Status |','| --- | --- |',...row.verdicts.map((v,i)=>'| '+(i+1)+' | '+v+' |'),'']
 if(!row.cleanup)table.push('Session cleanup was not confirmed.')
 appendFileSync(env.GITHUB_STEP_SUMMARY,table.join('\n')+'\n')
 writeFileSync('cross-result.json',JSON.stringify(row)+'\n',{mode:0o600,flag:'wx'})
 console.log('MCP client acceptance',client,row.verdicts.join(' '),row.stage??'')
 if(!smoke)return row.ok?0:1
 const first=client==='workbuddy'
 check(row.complete&&row.version&&row.cleanup&&row.pages===2&&row.pagesRead===(first?1:2)&&row.posts===(first?10:13)&&
  row.calls===(first?2:3)&&row.ok===!first&&row.verdicts.join('/')===(first?'PASS/PASS/HIDDEN':'PASS/PASS/PASS'),'OBSERVATION')
 return 0
}
run().then(code=>{process.exitCode=code}).catch(()=>{
 console.error('MCP check stopped. Review the execution environment, plan approval and client status.')
 process.exitCode=2
})
