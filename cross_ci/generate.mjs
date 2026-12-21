import {readFileSync,writeFileSync} from 'node:fs'
import {parseArgs} from 'node:util'
import {read,parse} from '../consent_review/review.mjs'
import {policy} from './policy.mjs'
import {scope,generate} from '../web/ci/workflow.mjs'

try{
 const {values:v}=parseArgs({options:Object.fromEntries(['plan','pages','clients','os','out'].map(k=>[k,{type:'string'}]))})
 const text=read(v.plan)
 if(Buffer.byteLength(text)>24000)throw Error()
 const plan=parse(text)
 const pages=Number(v.pages)
 const {digest}=policy(plan,plan.endpoint,pages)
 const options={pages,size:plan.cases.length,selected:v.clients.split(','),os:v.os.split(',').map(os=>os+'-latest')}
 const {jobs,calls,posts}=scope(options)
 const template=readFileSync(new URL('../web/ci/approved.yml',import.meta.url),'utf8').replaceAll('\r\n','\n')
 const result=generate(template,options)
 if(!v.out?.endsWith('.yml'))throw Error()
 writeFileSync(v.out,result,{mode:0o600,flag:'wx'})
 console.log('MCP_APPROVED_PLAN_HASH='+digest)
 console.log('Jobs',jobs,'· Maximum calls',calls,'· Maximum POSTs',posts)
}catch{
 console.error('Use a new output file and an approved synthetic plan. Example:')
 console.error('node cross_ci/generate.mjs --plan monitor/example/plan.json --pages 2 --os windows,macos,ubuntu --clients codex --out mcp-client.yml')
 process.exitCode=2
}
