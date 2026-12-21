import {lstatSync,readFileSync,writeFileSync,appendFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {aggregate,markdown} from './summary.mjs'
import {parse} from '../consent_review/review.mjs'
import {targets,versions,smokeRepo} from './policy.mjs'
import assert from 'node:assert/strict'

const env=process.env
try{
 assert.equal(process.argv.length,2)
 assert.equal(env.GITHUB_ACTIONS,'true')
 assert.equal(env.GITHUB_EVENT_NAME,'workflow_dispatch')
 const selected=env.COLLECT_CLIENTS.split(', ')
 const os=env.COLLECT_SYSTEMS.split(', ').map(v=>Object.keys(targets).find(k=>targets[k]===v))
 const rows=[]
 const base='client-records'
 for(const item of readdirSync(base)){
   const folder=join(base,item)
   assert.ok(lstatSync(folder).isDirectory())
   const file=join(folder,'cross-result.json')
   const stat=lstatSync(file)
   assert.ok(stat.isFile()&&stat.size<=8192)
   const row=parse(readFileSync(file,'utf8'))
   assert.equal('cross-'+row.client+'-'+targets[row.os],item)
   rows.push(row)
 }
 const report=aggregate(rows,{os,selected,run:env.GITHUB_RUN_ID,size:Number(env.CROSS_CASES),pages:Number(env.CROSS_PAGES)})
 const summary=markdown(report,true)
 appendFileSync(env.GITHUB_STEP_SUMMARY,summary)
 for(const [file,data] of [['acceptance.md',summary],['acceptance.zh.md',markdown(report)],['acceptance.json',JSON.stringify(report,null,2)+'\n']]){
   writeFileSync(file,data,{flag:'wx',mode:0o600})
 }
 if(env.GITHUB_REPOSITORY===smokeRepo){
   assert.equal(report.expected,15)
   assert.equal(report.calls,42)
   assert.equal(report.posts,186)
   assert.equal(report.counts.PASS,42)
   assert.equal(report.counts.HIDDEN,3)
   assert.ok(report.jobs.every(r=>r.complete&&r.version===versions[r.client]&&r.cleanup&&
     r.verdicts.join('/')===(r.client==='workbuddy'?'PASS/PASS/HIDDEN':'PASS/PASS/PASS')))
 }else process.exitCode=report.ok?0:1
}catch{
 console.error('Missing or inconsistent client records. Review the jobs before attempting another run.')
 process.exitCode=2
}
