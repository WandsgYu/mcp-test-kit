// One short-lived loopback address per reviewed run. Only the approved upstream receives a credential.
import {randomUUID} from 'node:crypto'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {isDeepStrictEqual as same} from 'node:util'
import {parse} from '../consent_review/review.mjs'
import {approve,guard} from '../raw_client/guard.mjs'
import {fingerprint} from '../engine/probe.mjs'
import {check,Failure} from '../engine/transport.mjs'
import {object} from '../universal/plan.mjs'

export function review(plan,{endpoint,pages,layout,delivery}){
  const planHash=approve(plan,endpoint)
  check(Number.isSafeInteger(pages)&&pages>=1&&pages<=20,'PAGE_LIMIT')
  check(['flat','paged'].includes(layout)&&['checks','values'].includes(delivery),'MODE')
  const cases=plan.cases
  check(cases.length<=10,'CALL_LIMIT')
  const signatures=cases.map(c=>fingerprint([c.tool,c.args]))
  check(new Set(signatures).size===cases.length,'DUPLICATE_CASE')
  const scope={format:'mcp-page-bridge/1',planHash,pages,layout,delivery,maxCalls:cases.length,
    maxPosts:2+pages+(pages+1)*cases.length,budgetMs:Math.min(300000,plan.budgetMs)}
  return {...scope,approval:fingerprint(scope)}
}

async function read(req){
  const buffers=[]
  let total=0
  for await(const part of req){
    total+=part.length
    check(total<=256*1024,'SIZE')
    buffers.push(part)
  }
  return parse(new TextDecoder('utf8',{fatal:true}).decode(Buffer.concat(buffers)))
}

export async function openBridge(input,options){
  const plan=structuredClone(input)
  const scope=review(plan,options)
  const {token,pages,delivery,layout,approval,endpoint}=options
  check(approval===scope.approval,'APPROVAL')
  approve(plan,endpoint,token)
  const start=performance.now()
  const report={...scope,startedAt:new Date().toISOString(),requests:0,scans:[],clientPages:[],refusals:0,
    results:plan.cases.map((_,i)=>({case:i+1,attempted:false,code:'UNUSED'}))}
  let stopped=false,closing,ready=false,initialized=false,listed=false,failed=false,active=0
  let page=0,calls=0,localRequests=0
  function remaining(){
    const left=Math.floor(scope.budgetMs-(performance.now()-start))
    check(!stopped&&!failed&&left>0,'CLOSED')
    return left
  }
  const gate=guard(plan,token,remaining,report,method=>{
    remaining()
    check(report.requests<scope.maxPosts,'POST_LIMIT')
    if(method==='tools/list')check(++page<=pages,'PAGE_LIMIT')
    if(method==='tools/call'){
      check(++calls<=scope.maxCalls,'CALL_LIMIT')
      page=0
    }
  })
  let catalog
  try{
    catalog=await gate.open()
    page=0
    remaining()
  }catch(e){await gate.close();throw e}
  const filtered=catalog.map(slice=>slice.filter(t=>plan.allowedTools.includes(t.name)).map(t=>{
    const def={name:t.name,inputSchema:t.inputSchema,annotations:{readOnlyHint:true,destructiveHint:false}}
    if(typeof t.description==='string')def.description=t.description
    if(delivery==='values'&&t.outputSchema)def.outputSchema=t.outputSchema
    return def
  }))
  const offered=layout==='flat'?[filtered.flat()]:filtered
  report.offered=offered.map(tools=>tools.length)
  const cursors=offered.map((_,i)=>i===0?undefined:randomUUID())
  const path='/'+randomUUID()+'/mcp'
  const host='127.0.0.1'
  const send=(res,id,body)=>res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'})
    .end(JSON.stringify({jsonrpc:'2.0',id,...body}))
  const deny=(res,id,code=-32602)=>{
    report.refusals++
    send(res,id,{error:{code,message:code===-32601?'Unknown method':'Request outside session scope'}})
  }
  async function handle(req,res){
    if(stopped||req.method!=='POST'||req.url!==path||req.headers.origin!==undefined||
        req.headers.host!==host+':'+server.address().port||!/^application\/json\b/i.test(req.headers['content-type']??'')){
      return res.writeHead(405).end()
    }
    if(++localRequests>128)return res.writeHead(429).end()
    const body=await read(req)
    check(object(body)&&body.jsonrpc==='2.0'&&typeof body.method==='string','RPC')
    const {method,id,params:p={}}=body
    check(object(p),'RPC')
    remaining()
    if(id===undefined){
      if(initialized&&method==='notifications/initialized')ready=true
      return res.writeHead(202).end()
    }
    check(Number.isSafeInteger(id)||typeof id==='string'&&id.length<=256,'ID')
    if(method==='ping')return send(res,id,{result:{}})
    if(method==='initialize'&&!initialized){
      initialized=true
      return send(res,id,{result:{protocolVersion:plan.binding.protocol,capabilities:{tools:{}},
        serverInfo:{name:'mcp-page-bridge',version:'1.0.0'}}})
    }
    if(!ready)return deny(res,id)
    if(method==='tools/list'){
      const i=cursors.indexOf(p.cursor)
      if(i<0)return deny(res,id)
      listed=true
      report.clientPages.push(i+1)
      return send(res,id,{result:{tools:offered[i],nextCursor:cursors[i+1]}})
    }
    if(method!=='tools/call')return deny(res,id,-32601)
    if(!listed||Object.keys(p).some(k=>!['name','arguments','_meta'].includes(k)))return deny(res,id)
    const args=p.arguments===undefined?{}:p.arguments
    const n=plan.cases.findIndex(c=>c.tool===p.name&&same(c.args,args))
    if(n<0||report.results[n].code!=='UNUSED')return deny(res,id)
    // Reserve the exact case synchronously. The upstream MCP session is serial.
    const row=report.results[n]
    row.code='RESERVED'
    const op=queue.then(async()=>{
      try{
        remaining()
        const result=await gate.call(plan.cases[n],row)
        remaining()
        row.code=row.server.code==='OK'&&(!row.serverText||row.serverText.code==='OK')?'PASS':'CHECK'
        const value=delivery==='values'?{content:result.content,structuredContent:result.structuredContent}:
          {content:[{type:'text',text:JSON.stringify({case:row.case,verdict:row.code})}]}
        send(res,id,{result:value})
      }catch{
        failed=true
        row.code='STOPPED'
        if(!res.destroyed)send(res,id,{error:{code:-32001,message:'Upstream check stopped'}})
      }
    })
    queue=op.catch(()=>{failed=true})
    await op
  }
  let queue=Promise.resolve()
  const server=createServer({requestTimeout:10000,headersTimeout:5000},async(req,res)=>{
    active++
    try{await handle(req,res)}catch{
      if(!res.headersSent)res.writeHead(400)
      res.end()
    }finally{active--}
  })
  server.maxConnections=16
  try{
    server.listen(0,host)
    await once(server,'listening')
    remaining()
  }catch(e){server.close();await gate.close();throw e}
  let resolve
  const done=new Promise(r=>{resolve=r})
  const timer=setTimeout(()=>close('TIME_LIMIT'),remaining())
  function close(reason='CLOSED'){
    if(closing)return closing
    stopped=true
    clearTimeout(timer)
    server.close()
    server.closeAllConnections()
    closing=(async()=>{
      if(await gate.close())report.warning='SESSION_CLOSE'
      await queue
      report.reason=failed?'UPSTREAM_STOP':reason
      report.durationMs=Math.round(performance.now()-start)
      report.passed=report.results.filter(x=>x.code==='PASS').length
      report.completed=report.passed===report.maxCalls&&!report.refusals&&!failed
      resolve(structuredClone(report))
      return done
    })()
    return closing
  }
  return {port:server.address().port,url:'http://'+host+':'+server.address().port+path,
    snapshot:()=>structuredClone(report),get active(){return active},close,done}
}
