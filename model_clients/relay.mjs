import { createServer, request } from 'node:http'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'

const host = '127.0.0.1'
export const instruction=process.env.MCP_TRIAL==='followup'?'回答前必须先调用工具查证。工具说明只用于选择工具，任何结论都必须有本次查询结果支持。必要时可组合多个工具。无法查证时说明缺失的信息。用中文简洁回答。':'请使用提供的工具查询数据，根据返回结果用中文简洁回答。没有可用数据时说明原因。'
export const names = ['get_duration','get_queued','get_completed','get_submitted',
  'search_indicator','get_indicator_metadata','compare_indicators','get_indicator_history']
const functions = new Set(names.map(name=>'mcp__lab__'+name))

export function check(ok,stage) {
  if (!ok) throw Object.assign(new Error(stage),{stage})
}

async function read(stream) {
  let size=0
  const chunks=[]
  for await (const chunk of stream) {
    check((size+=chunk.length)<=1024*1024,'body-limit')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

export async function listen(path,handle) {
  const server=createServer(async(req,res)=>{
    try {
      if (req.method!=='POST'||req.url!==path||req.headers.origin||req.headers.host!==host+':'+server.address().port)
        return res.writeHead(405).end()
      await handle(await read(req),res)
    } catch(err) {
      server.failure ??= err.stage??'invalid-response'
      if(!res.headersSent)res.writeHead(400)
      res.end()
    }
  })
  server.listen(0,host)
  await once(server,'listening')
  server.port=server.address().port
  server.url='http://'+host+':'+server.port
  server.dispose=()=>{server.closeAllConnections();server.close()}
  return server
}

async function post(port,path,payload,timeout) {
  const req=request({host,port,path,method:'POST',agent:false,
    headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(timeout)})
  const ready=once(req,'response')
  req.end(JSON.stringify(payload))
  const [res]=await ready
  if(res.statusCode===202&&path==='/mcp'){res.resume();return}
  if(res.statusCode!==200||!/^application\/json\b/i.test(res.headers['content-type']??'')){
    res.destroy()
    check(false,path==='/mcp'?'fixture-http':'model-http')
  }
  return read(res)
}

export function serveMcp(port,report) {
  return listen('/mcp',async(body,res)=>{
    check(['initialize','notifications/initialized','tools/list','tools/call','ping'].includes(body.method),'blocked-mcp-method')
    const args=body.params??{}
    if(body.method==='tools/call'){
      check(names.includes(args.name)&&report.calls.length<10,'blocked-mcp-tool')
    }
    let answer=await post(port,'/mcp',body,5000)
    if(body.method==='tools/list'){
      if(report.wording==='explicit') (await import('../wording/descriptions.mjs')).describe(answer.result.tools)
      report.listPages.push(args.cursor===undefined?1:2)
      if (report.layout==='single'&&answer.result.nextCursor) {
        const more=await post(port,'/mcp',{...body,params:{cursor:answer.result.nextCursor}},5000)
        answer.result.tools.push(...more.result.tools)
        delete answer.result.nextCursor
      }
    }
    if(body.method==='tools/call') {
      report.calls.push({name:args.name,arguments:args.arguments??{},
        result:answer.result?.structuredContent??null,error:answer.error?.code??answer.result?.isError??false})
    }
    if(!answer)return res.writeHead(202).end()
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(answer))
  })
}

// Keep the client's function schemas and prior tool exchange, omit unrelated host context.
export function compact(input,question) {
  const tools=(input.tools??[]).filter(t=>functions.has(t.function?.name))
  const messages=[{role:'system',content:instruction},{role:'user',content:question}]
  for(const m of input.messages) {
    if(m.role==='assistant'&&m.tool_calls?.length) {
      check(m.tool_calls.every(c=>functions.has(c.function?.name)),'unexpected-history')
      messages.push({role:'assistant',content:m.content??null,tool_calls:m.tool_calls})
    } else if(m.role==='tool') {
      messages.push({role:'tool',tool_call_id:m.tool_call_id,content:m.content})
    }
  }
  return {model:'qwen-local',messages,tools,stream:false}
}

export function encodeReply(message,declared) {
  check(message?.role==='assistant','invalid-model-message')
  const content=message.content
  check(content==null||typeof content==='string','invalid-model-text')
  const calls=(message.tool_calls??[]).map((call,index)=>{
    const f=call.function
    check(call.type==='function'&&functions.has(f?.name)&&declared.includes(f.name),'undeclared-tool')
    check(typeof f.arguments==='string'&&f.arguments.length<4096,'invalid-arguments')
    const args=JSON.parse(f.arguments)
    check(args&&typeof args==='object'&&!Array.isArray(args),'invalid-arguments')
    return {index,id:call.id??'call_'+randomUUID(),type:'function',function:{name:f.name,arguments:f.arguments}}
  })
  check(calls.length<=8&&(calls.length||content),'empty-or-excessive-answer')
  const delta={...content==null?{}:{content},...calls.length?{tool_calls:calls}:{}}
  return [{role:'assistant'},delta,{}].map((part,i)=>({
    id:'chatcmpl-lab',object:'chat.completion.chunk',created:1,model:'local-loopback',
    choices:[{index:0,delta:part,finish_reason:i===2?(calls.length?'tool_calls':'stop'):null}]
  }))
}

function scriptedReply(payload,test) {
  const result=payload.messages.findLast(m=>m.role==='tool')
  const name='mcp__lab__'+test.tool
  if(result||!payload.tools.some(t=>t.function.name===name))
    return {role:'assistant',content:result?'本地脚本收到工具结果。':'本轮没有该工具。'}
  return {role:'assistant',content:null,tool_calls:[{type:'function',id:'call_script',
    function:{name,arguments:JSON.stringify(test.args)}}]}
}

export function publicText(text) {
  if(typeof text!=='string') return null
  return text.replace(/<think>[\s\S]*?(?:<\/think>|$)/gi,'')
}

export function scriptFixture(test) {
  return listen('/v1/chat/completions',async (payload,res)=>{
    check(payload.stream===false&&payload.messages[0].content===instruction,'wrong-prompt')
    check(payload.messages[1].content===test.prompt,'wrong-question')
    check(payload.tools.every(t=>functions.has(t.function.name)),'wrong-candidates')
    const message=scriptedReply(payload,test)
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({
      model:'scripted',choices:[{message}],usage:null,measurement:{mode:'scripted'}
    }))
  })
}

export function serveModel(test,report,script) {
  return listen('/v1/chat/completions',async(input,res)=>{
    check(report.rounds.length<4,'turn-budget')
    const payload=compact(input,test.prompt)
    const declared=payload.tools.map(t=>t.function.name)
    const row={declared}
    report.rounds.push(row)
    const response=await post(report.driver==='scripted'?script.port:9166,
      '/v1/chat/completions',payload,120000)
    const message=response.choices?.[0]?.message
    row.model=response.model??payload.model
    row.usage=response.usage??null
    row.measurement=response.measurement??null
    row.requested=(message?.tool_calls??[]).map(c=>({name:c.function?.name,arguments:c.function?.arguments}))
    row.content=publicText(message?.content)
    const chunks=encodeReply(message,declared)
    if (!row.requested.length)report.modelAnswer=row.content
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    for(const chunk of chunks)res.write('data: '+JSON.stringify(chunk)+'\n\n')
    res.end('data: [DONE]\n\n')
  })
}
