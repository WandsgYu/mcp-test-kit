import {parseArgs} from 'node:util'
import {lstatSync,mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {join} from 'node:path'
import {check,Failure} from '../engine/transport.mjs'
import {parse,read} from '../consent_review/review.mjs'
import {execute,validate} from './run.mjs'
import {markdown} from './summary.mjs'

const help=`node mcptest.mjs matrix --demo --clients codex,claude,pi,workbuddy,sdk --out NEW_DIR
node mcptest.mjs matrix --config PLAN --endpoint EXACT_URL --clients CLIENTS --max-calls N --max-posts N --out NEW_DIR --authorize-read-only [--token-stdin] [--en]
macOS · Node 24 · python3.12 for codex/claude/sdk. Use one client name or a comma-separated list.
Set --max-calls to the exact number of cases multiplied by the number of clients.
The POST limit includes catalog scans. Session cleanup may issue a DELETE.`
const number=s=>/^[1-9]\d{0,4}$/.test(s)?Number(s):NaN
async function main(){
  const {values:v}=parseArgs({options:Object.fromEntries([
    ...['config','endpoint','clients','max-calls','max-posts','out'].map(k=>[k,{type:'string'}]),
    ...['authorize-read-only','token-stdin','demo','en','help'].map(k=>[k,{type:'boolean'}])
  ])})
  if(v.help){console.log(help);return 0}
  check(process.platform==='darwin'&&process.versions.node.split('.')[0]==='24','MAC_NODE_24_REQUIRED')
  check(v.clients&&v.out,'USAGE')
  const selected=v.clients.split(',')
  let fixture,plan,token
  try{
    if(v.demo){
      check(!['config','endpoint','token-stdin','max-calls','max-posts','authorize-read-only'].some(k=>k in v),'MIXED_MODE')
      plan=parse(readFileSync(join(import.meta.dirname,'../monitor/example/plan.json'),'utf8'))
      fixture=spawn(process.execPath,[join(import.meta.dirname,'../acceptance/server.mjs'),'--port','0'],{env:{},stdio:['ignore','pipe','ignore']})
      const [ready]=await Promise.race([once(fixture.stdout,'data'),once(fixture,'exit').then(()=>{throw new Failure('FIXTURE')})])
      plan.endpoint=String(ready).trim()
      check(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/.test(plan.endpoint),'FIXTURE')
    }else{
      check(v.config&&v.endpoint&&v['authorize-read-only']&&lstatSync(v.config).size<=2097152,'USAGE')
      plan=parse(read(v.config))
      if(v['token-stdin']){
        check(!process.stdin.isTTY,'TOKEN_PIPE')
        token=''
        for await(const part of process.stdin){token+=part;check(token.length<=4099,'TOKEN')}
        token=token.replace(/\r?\n$/,'')
      }
    }
    const options={selected,authorized:true,endpoint:v.demo?plan.endpoint:v.endpoint,token,
      maxCalls:v.demo?selected.length*3:number(v['max-calls']),maxPosts:v.demo?selected.length*13:number(v['max-posts'])}
    validate(plan,options)
    mkdirSync(v.out,{mode:0o700})
    const save=(name,value)=>writeFileSync(join(v.out,name+'.json'),JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600})
    const result=await execute(plan,options,save)
    save('matrix',result)
    const body=markdown(result,v.en)
    writeFileSync(join(v.out,'matrix.md'),body,{flag:'wx',mode:0o600})
    console.log(body)
    return result.summary.ok?0:1
  }finally{fixture?.kill()}
}
try{process.exitCode=await main()}catch(e){
  console.error(e instanceof Failure?e.message:e.code==='EEXIST'?'Use a new private output directory.':'Check the original v2 plan, local installation and command options.')
  process.exitCode=2
}
