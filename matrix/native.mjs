import {spawn} from 'node:child_process'
import {mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {release} from 'node:os'
import {randomUUID} from 'node:crypto'
import {isDeepStrictEqual as same} from 'node:util'
import {listen} from '../model_clients/relay.mjs'
import {Failure,check} from '../engine/transport.mjs'
import {approve,guard,controller,observed} from '../raw_client/guard.mjs'
import {profile} from '../raw_client/isolate.mjs'

async function drive(client,url,home,cases,remaining){
  const port=Number(new URL(url).port)
  const policy=profile(home,[port],'@NATIVE@')+'\n(allow file-read-metadata (literal "/etc") (literal "/var") (literal "/tmp"))'
  const ms=remaining()
  const child=spawn('python3.12',['-IB',join(import.meta.dirname,'drive.py')],{
    cwd:home,env:{PATH:process.env.PATH,HOME:home,TMPDIR:home},stdio:['pipe','pipe','ignore'],detached:true
  })
  const kill=()=>{if(child.pid)try{process.kill(-child.pid,'SIGKILL')}catch{}}
  let raw='',stop
  const timeout=setTimeout(()=>{stop='BUDGET';kill()},ms)
  try{
    child.stdout.setEncoding('utf8')
    child.stdout.on('data',data=>{
      if(stop)return
      raw+=data
      if(raw.length>12*1024*1024){stop='CLIENT_SIZE';kill()}
    })
    child.stdin.on('error',()=>{})
    const done=new Promise(resolve=>{
      child.on('error',()=>resolve(-1))
      child.on('close',code=>resolve(code))
    })
    child.stdin.end(JSON.stringify({client,url,cases,timeout:Math.max(1,ms-1500),policy}))
    const status=await done
    check(!stop,stop)
    check(status!==-1,'PYTHON_REQUIRED')
    const events=raw.trim().split('\n').filter(Boolean).map(line=>JSON.parse(line))
    const last=events.at(-1)
    if(status!==0&&client==='sdk'&&last?.error==='OutputSchema'&&events.length>=2){
      return [...events.slice(0,-1),{rejection:'OUTPUT_SCHEMA'}]
    }
    check(status===0,({FileNotFoundError:'CLIENT_REQUIRED',PackageNotFoundError:'SDK_REQUIRED',TimeoutError:'BUDGET'})[last?.error]??'DRIVER')
    check(/^\d+\.\d+\.\d+[a-zA-Z0-9.-]{0,32}$/.test(events[0]?.version),'CLIENT_VERSION')
    return events
  }finally{clearTimeout(timeout)}
}

function verdict(reply,task){
  if(reply.isError)return {code:'TOOL_ERROR'}
  if(reply.structuredContent!=null)return observed('native',JSON.stringify(reply.structuredContent),task)
  const texts=reply.content?.filter(x=>x.type==='text')??[]
  if(texts.length!==1)return {code:'AMBIGUOUS_TEXT'}
  return observed('native',texts[0].text,task)
}

export async function native(client,plan,options){
  check(process.platform==='darwin','AUTHORIZATION')
  return runNative(drive,'/private/tmp/stock-client-',client,plan,options)
}
export async function runNative(driver,prefix,client,plan,{endpoint,token,authorized,beforePost}){
  check(['codex','claude','sdk'].includes(client)&&authorized,'AUTHORIZATION')
  const start=performance.now(),planHash=approve(plan,endpoint,token)
  const report={format:'mcp-matrix-client/1',planHash,client,startedAt:new Date().toISOString(),os:process.platform,release:release(),
    arch:process.arch,node:process.version,driver:client==='claude'?'scripted':'direct',requests:0,clientPages:0,scans:[],completed:false,ok:false,
    results:plan.cases.map((_,i)=>({case:i+1,attempted:false,visible:null,code:'BLOCKED'}))}
  function remaining(){
    const ms=Math.floor(plan.budgetMs-(performance.now()-start))
    check(ms>0,'BUDGET')
    return ms
  }
  const home=await mkdtemp(prefix)
  const path='/'+randomUUID()+'/mcp'
  let gate,relay,discovery,error,active=false,busy=false,count=0,initialized=false,notified=false
  const fail=e=>e instanceof Failure?e.message:'CLIENT'
  const allowed=()=>check(active&&!error&&!relay.failure,'SESSION')
  async function route(body){
    const p=body.params??{}
    check(body.jsonrpc==='2.0','RPC')
    if(body.method==='initialize'){
      check(!initialized&&body.id!==undefined,'INIT')
      initialized=true
      report.clientProtocol=/^20\d\d-\d\d-\d\d$/.test(p.protocolVersion)?p.protocolVersion:null
      return discovery.mcp(body)
    }
    check(initialized,'INIT')
    if(body.method==='notifications/initialized'){
      check(!notified,'ORDER')
      notified=true
      return
    }
    check(notified,'ORDER')
    if(body.method==='tools/list'||body.method==='ping')return discovery.mcp(body)
    if(body.method==='resources/list')return {resources:[]}
    if(body.method==='resources/templates/list')return {resourceTemplates:[]}
    if(body.method==='prompts/list')return {prompts:[]}
    check(body.method==='tools/call'&&body.id!==undefined&&report.clientPages>0&&!busy&&count<plan.cases.length,'UNREQUESTED')
    const task=plan.cases[count]
    check(p.name===task.tool&&same(p.arguments===undefined?{}:p.arguments,task.args)&&Object.keys(p).every(k=>['name','arguments','_meta'].includes(k)),'CALL_MISMATCH')
    const row=report.results[count++]
    row.visible=true
    row.code='NOT_RETURNED'
    busy=true
    try{return await gate.call(task,row)}finally{busy=false}
  }
  try{
    relay=await listen(path,async(body,res)=>{
      try{
        allowed()
        remaining()
        if(body.method==='server/discover')return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({jsonrpc:'2.0',id:body.id,error:{code:-32601,message:'Method not found'}}))
        const result=await route(body)
        if(result===undefined)return res.writeHead(202).end()
        res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({jsonrpc:'2.0',id:body.id,result}))
      }catch(e){error??=fail(e);res.writeHead(400).end()}
    })
    const url=relay.url+path
    report.version=(await driver(client,url,home,[],remaining))[0].version
    active=true
    gate=guard(plan,token,()=>{allowed();return remaining()},report,beforePost)
    const pages=await gate.open()
    discovery=controller(client,plan,report,gate,pages)
    const tasks=plan.cases.map(({tool,args},index)=>({tool,args,index}))
    const events=await driver(client,url,home,tasks,remaining)
    allowed()
    active=false
    const refused=events.at(-1).rejection
    const received=events.length-2
    check(events[0].version===report.version&&received>=0&&received<=count,'INCOMPLETE')
    for(const [index,row] of report.results.slice(0,received).entries()){
      const event=events[index+1]
      check(event.index===index&&event.reply&&row.attempted&&row.server,'CLIENT_ORDER')
      row.clientSource=event.reply.structuredContent!=null?'structuredContent':'text'
      row.client=verdict(event.reply,plan.cases[index])
      row.code=row.server.code==='OK'?row.client.code:'SERVER_'+row.server.code
    }
    if(refused){
      check(count===received+1,'CLIENT_ORDER')
      const row=report.results[received]
      row.client={code:refused}
      row.code=row.server?.code==='OK'?refused:'SERVER_'+row.server.code
      throw new Failure(refused)
    }
    check(count===tasks.length&&received===count&&Number.isSafeInteger(events.at(-1).visible),'INCOMPLETE')
    report.visibleTools=events.at(-1).visible
    report.completed=true
    report.ok=report.results.every(x=>x.code==='OK')
  }catch(e){
    report.error=error??fail(e)
  }finally{
    active=false
    relay?.dispose()
    if(gate&&await gate.close())report.warning='SESSION_CLOSE'
    await rm(home,{recursive:true,force:true})
    report.durationMs=Math.round(performance.now()-start)
  }
  return report
}
