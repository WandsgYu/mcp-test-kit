// Finite, serial and opt-in. Never read a changed plan between observations.
import {mkdirSync,readFileSync,lstatSync,writeFileSync,appendFileSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {parseArgs} from 'node:util'
import {validate} from '../universal/plan.mjs'
import {run} from '../universal/runner.mjs'

function requireOk(value,code){if(!value)throw Error(code)}
function number(value,low,high){
  const n=Number(value)
  requireOk(Number.isInteger(n)&&n>=low&&n<=high,'INVALID_LIMIT')
  return n
}
async function main(){
  const {values:v}=parseArgs({options:Object.fromEntries(['config','out','count','interval','max-calls','token-env','allow-endpoint'].map(name=>[name,{type:'string'}]))})
  requireOk(v.config&&v.out,'MISSING_ARGUMENT')
  const entry=lstatSync(v.config)
  requireOk(entry.isFile()&&entry.size<524288,'INVALID_PLAN')
  const plan=JSON.parse(readFileSync(v.config,'utf8'))
  const planHash=validate(plan)
  requireOk(plan.version===2,'BOUND_PLAN_REQUIRED')
  const count=number(v.count,1,288)
  const interval=number(v.interval,60,86400)*1000
  const max=number(v['max-calls'],1,864)
  requireOk(plan.cases.length*count<=max,'CALL_BUDGET')
  requireOk(interval>=plan.budgetMs,'INTERVAL_TOO_SHORT')
  requireOk(!v['token-env']||v['allow-endpoint']===plan.endpoint,'ENDPOINT_MISMATCH')
  const token=v['token-env']&&process.env[v['token-env']]
  requireOk(!v['token-env']||(token&&/^[!-~]+$/.test(token)),'TOKEN_MISSING')
  mkdirSync(v.out,{mode:0o700})
  const save=(name,x)=>writeFileSync(join(v.out,name),JSON.stringify(x,null,2)+'\n',{flag:'wx',mode:0o600})
  const start=Date.now()
  save('schedule.json',{format:'mcp-monitor/1',start:new Date(start).toISOString(),count,intervalMs:interval,planHash,maxToolCalls:max})
  let spent=0,errors=0
  for(let i=0;i<count;i++){
    const due=start+i*interval
    if(due>Date.now())await delay(due-Date.now())
    const summary={slot:i+1,due:new Date(due).toISOString()}
    if(Date.now()-due>=interval){
      summary.status='MISSED'
    }else{
      const report=await run(plan,{token})
      spent+=report.calls
      const file='run-'+String(i+1).padStart(3,'0')+'.json'
      save(file,report)
      Object.assign(summary,{file,status:report.ok?'PASS':report.complete?'FAIL':'INCOMPLETE',
        started:report.startedAt,ms:report.durationMs,calls:report.calls,spent,code:report.error||null})
    }
    appendFileSync(join(v.out,'index.jsonl'),JSON.stringify(summary)+'\n',{mode:0o600})
    console.log(summary.slot,summary.status,summary.ms??'-',summary.code??'')
    if(summary.status!=='PASS')process.exitCode=1
    errors=summary.status==='INCOMPLETE'?errors+1:0
    if(errors>=3)break
    if(['HTTP_429','PROTOCOL_CHANGED','SERVER_CHANGED','TOOL_SET_CHANGED','TOOL_DEFINITION_CHANGED','HTTP_401','HTTP_403','UNSAFE_TOOL'].includes(summary.code))break
  }
}
main().catch(e=>{
  console.error(/^[A-Z_]{2,40}$/.test(e.message)?e.message:'Check the approved plan, budget and output path.')
  process.exitCode=2
})
