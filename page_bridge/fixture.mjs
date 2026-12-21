import {once} from 'node:events'
import {spawn} from 'node:child_process'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {review,openBridge} from './bridge.mjs'

export function example(){
  return JSON.parse(readFileSync(new URL('../monitor/example/plan.json',import.meta.url)))
}
export async function fixture(fn){
  const server=spawn(process.execPath,[join(import.meta.dirname,'../acceptance/server.mjs'),'--port','0'],
    {env:{},stdio:['ignore','pipe','ignore']})
  try{
    const reader=createInterface({input:server.stdout})
    const [url]=await once(reader,'line',{signal:AbortSignal.timeout(5000)})
    reader.close()
    assert.match(url,/^http:\/\/127\.0\.0\.1:\d+\/mcp$/)
    const plan=example()
    plan.endpoint=url
    await fn(plan)
  }finally{server.kill()}
}
export function options(plan,changes={}){
  const scope={endpoint:plan.endpoint,pages:2,layout:'flat',delivery:'checks',...changes}
  return {...scope,approval:review(plan,scope).approval}
}
export function session(fn,changes={}){
  return fixture(async plan=>{
    const bridge=await openBridge(plan,options(plan,changes))
    try{await fn(bridge,plan)}finally{await bridge.close()}
  })
}
