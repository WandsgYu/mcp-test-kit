import {run} from '../raw_client/cli.mjs'
import {approve} from '../raw_client/guard.mjs'
import {check} from '../engine/transport.mjs'
import {native} from './native.mjs'
import {titles,summarize} from './summary.mjs'
export function budget(maxCalls,maxPosts){
  let calls=0,posts=0
  return {
    spend(method){
      check(posts<maxPosts,'POST_LIMIT')
      if(method==='tools/call'){
        check(calls<maxCalls,'CALL_LIMIT')
        calls++
      }
      posts++
    },
    get usage(){return {calls,posts}}
  }
}
export function validate(plan,{selected,endpoint,token,maxCalls,maxPosts,authorized}){
  check(authorized===true&&Array.isArray(selected)&&selected.length>0&&new Set(selected).size===selected.length&&selected.every(k=>Object.hasOwn(titles,k)),'CLIENTS')
  const digest=approve(plan,endpoint,token)
  check(Number.isSafeInteger(maxCalls)&&maxCalls===plan.cases.length*selected.length,'CALL_LIMIT')
  check(Number.isSafeInteger(maxPosts)&&maxPosts>=3*selected.length&&maxPosts<=20000,'POST_LIMIT')
  return digest
}
export async function execute(plan,options,save){
  const planHash=validate(plan,options)
  const {selected,endpoint,token,maxCalls,maxPosts}=options
  const startedAt=new Date().toISOString(),reports=[]
  const meter=budget(maxCalls,maxPosts)
  for(const client of selected){
    const runner=['pi','workbuddy'].includes(client)?run:native
    const report=await runner(client,plan,{endpoint,token,authorized:true,beforePost:meter.spend})
    reports.push(report)
    save(client,report)
    if(!report.completed&&!['PYTHON_REQUIRED','SDK_REQUIRED','CLIENT_REQUIRED','CLIENT_VERSION','DRIVER','CLIENT_OR_GATEWAY'].includes(report.error))break
  }
  const summary=summarize(reports,selected,plan.cases.length)
  check(summary.posts===meter.usage.posts&&summary.calls===meter.usage.calls,'METER')
  return {format:'mcp-local-matrix/1',startedAt,planHash,selected,maxCalls,maxPosts,summary,reports}
}
