import {isDeepStrictEqual as same} from 'node:util'
import {randomUUID} from 'node:crypto'
import {http,check,Failure} from '../engine/transport.mjs'
import {fingerprint,versions} from '../engine/probe.mjs'
import {redact} from '../engine/inspect.mjs'
import {bindCatalog,mismatch} from '../universal/binding.mjs'
import {evaluate,object,validate} from '../universal/plan.mjs'

export function approve(plan,endpoint,token) {
  const planHash=validate(plan)
  check(plan.version===2&&endpoint===plan.endpoint&&new URL(endpoint).href===endpoint,'BOUND_ENDPOINT_REQUIRED')
  check(plan.cases.every(c=>c.expect)&&plan.allowedTools.every(name=>plan.cases.some(c=>c.tool===name)),'ASSERTIONS_REQUIRED')
  if(token!==undefined) {
    check(new URL(endpoint).protocol==='https:'||new URL(endpoint).hostname==='127.0.0.1'||new URL(endpoint).hostname==='[::1]','TOKEN_DESTINATION')
    check(typeof token==='string'&&/^[A-Za-z0-9._~+/-]{8,4096}={0,2}$/.test(token),'TOKEN')
    check(!JSON.stringify(plan).includes(token),'TOKEN_IN_PLAN')
  }
  for(const c of plan.cases)check(same(c.args,redact(c.args)),'SENSITIVE_ARGUMENT')
  return planHash
}

export function guard(plan,token,remaining,report,beforePost) {
  const channel=http({url:plan.endpoint,token})
  const secrets=token?[token]:[]
  let seq=0,init
  async function send(method,params,row) {
    const ms=Math.min(plan.timeoutMs,remaining())
    const id=method==='notifications/initialized'?undefined:++seq
    let timer
    try {
      beforePost?.(method)
      if(row)row.attempted=true
      report.requests++
      return await Promise.race([channel.send({jsonrpc:'2.0',method,id,params}),
        new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Failure('TIMEOUT')),ms)})])
    } finally {clearTimeout(timer)}
  }
  async function scan() {
    const pages=[],hashes=new Map(),cursors=new Set()
    let cursor,size=0
    do {
      const page=await send('tools/list',cursor===undefined?{}:{cursor})
      check(Array.isArray(page.tools),'LIST')
      size+=Buffer.byteLength(JSON.stringify(page.tools))
      check(size<=4*1024*1024,'CATALOG_SIZE')
      for(const t of page.tools) {
        check(typeof t?.name==='string'&&t.name&&t.inputSchema?.type==='object'&&!hashes.has(t.name)&&hashes.size<10000,'LIST')
        const clean=redact(t,secrets)
        // Refuse masked definitions: the snapshot hash does not cover discarded values.
        check(same(clean,t)&&(!token||!JSON.stringify(t).includes(token)),'MASKED_DEFINITION')
        if(plan.allowedTools.includes(t.name))check(t.annotations?.readOnlyHint===true&&
          (t.annotations.destructiveHint===false||t.annotations.destructiveHint===undefined),'READ_ONLY_HINT')
        hashes.set(t.name,fingerprint(clean))
      }
      pages.push(page.tools)
      cursor=page.nextCursor
      if(cursor!==undefined) {
        check(typeof cursor==='string'&&cursor.length>0&&cursor.length<=4096&&!cursors.has(cursor)&&cursors.size<99,'CURSOR')
        cursors.add(cursor)
      }
    } while(cursor!==undefined)
    const live=bindCatalog(init.protocolVersion,redact(init.serverInfo,secrets),hashes)
    const issue=mismatch(plan.binding,live)
    report.scans.push({pages:pages.length,tools:hashes.size,code:issue??'OK'})
    check(!issue,issue)
    check(plan.allowedTools.every(n=>hashes.has(n)),'MISSING')
    return pages
  }
  return {
    async open(){
      init=await send('initialize',{protocolVersion:plan.binding.protocol,capabilities:{},clientInfo:{name:'mcp-readonly-relay',version:'1.0.0'}})
      check(versions.includes(init.protocolVersion),'PROTOCOL_CHANGED')
      report.protocol=init.protocolVersion
      check(typeof init.serverInfo?.name==='string'&&typeof init.serverInfo.version==='string'&&object(init.capabilities?.tools),'INIT')
      await send('notifications/initialized')
      return scan()
    },
    async call(c,row) {
      await scan()
      remaining()
      const since=performance.now()
      try {
        const result=await send('tools/call',{name:c.tool,arguments:c.args},row)
        check(!token||!JSON.stringify(result).includes(token),'CREDENTIAL_ECHO')
        check(Array.isArray(result.content)&&result.content.every(x=>typeof x?.type==='string'&&(x.type!=='text'||typeof x.text==='string'))
          &&(result.isError===undefined||typeof result.isError==='boolean'),'CONTENT')
        check(!result.isError,'TOOL_ERROR')
        const blocks=result.content.filter(x=>x.type==='text')
        if(result.structuredContent!==undefined) {
          check(object(result.structuredContent),'CONTENT')
          if(blocks.length===1)row.serverText=judge(decode(blocks[0].text),c)
          row.server=judge(result.structuredContent,c)
          row.source='structuredContent'
        } else if(blocks.length===1) {
          row.server=judge(decode(blocks[0].text),c)
          row.source='text'
        } else row.server={code:'AMBIGUOUS_TEXT'}
        return result
      } finally {row.callMs=Math.round(performance.now()-since)}
    },
    close:()=>channel.close()
  }
}
function decode(text) {
  try{return JSON.parse(text)}catch{return text}
}
function judge(data,c) {
  const failed=[]
  c.expect.forEach((rule,i)=>{if(!evaluate(data,rule,i).ok)failed.push(i+1)})
  return {code:failed.length?'ASSERTION':'OK',failed}
}
export function observed(client,content,c) {
  if(typeof content!=='string')return {code:'NO_TEXT'}
  let value=decode(content)
  if(client==='workbuddy') {
    if(!Array.isArray(value))return {code:'CLIENT_FORMAT'}
    const blocks=value.filter(x=>x?.type==='text'&&typeof x.text==='string')
    if(blocks.length!==1)return {code:'AMBIGUOUS_TEXT'}
    value=decode(blocks[0].text)
  }
  return judge(value,c)
}

// At most one outstanding script instruction. Consume it before the first await.
export function controller(client,plan,report,gateway,pages) {
  const cursors=pages.map(()=>randomUUID())
  const prefix='mcp__lab__'
  let pending,finished=false,index=0,listed=0,sent=0
  return {
    get finished(){return finished},
    async mcp(body) {
      const p=body.params??{}
      check(body.jsonrpc==='2.0'&&object(p),'RPC')
      switch(body.method) {
        case 'initialize':return {protocolVersion:plan.binding.protocol,capabilities:{tools:{}},serverInfo:{name:'local-readonly',version:'1'}}
        case 'notifications/initialized':return undefined
        case 'ping':return {}
        case 'tools/list':{
          check(listed<pages.length&&(listed===0?p.cursor===undefined:p.cursor===cursors[listed]),'CLIENT_PAGE')
          report.clientPages=++listed
          return {tools:pages[listed-1],...(listed<pages.length?{nextCursor:cursors[listed]}:{})}
        }
        case 'tools/call':{
          const op=pending
          check(op&&op.phase==='issued'&&body.id!==undefined,'UNREQUESTED')
          op.phase='busy'
          check(op.c.tool===p.name&&same(op.c.args,p.arguments===undefined?{}:p.arguments)&&Object.keys(p).every(k=>['name','arguments','_meta'].includes(k)),'ARGUMENT_MISMATCH')
          const result=await gateway.call(op.c,op.row)
          op.phase='returned'
          return result
        }
        default:throw new Failure('METHOD')
      }
    },
    next(input) {
      check(!finished&&listed&&Array.isArray(input.messages)&&Array.isArray(input.tools),'MODEL_ORDER')
      const history=input.messages.filter(m=>m.role==='tool')
      check(history.length===sent,'CLIENT_HISTORY')
      if(pending) {
        const last=history.at(-1)
        check(pending.phase==='returned'&&last?.tool_call_id===pending.id,'CLIENT_RESULT')
        const r=pending.row
        r.client=observed(client,last.content,pending.c)
        r.code=r.server.code==='OK'?r.client.code:'SERVER_'+r.server.code
        pending=undefined
      }
      const names=input.tools.map(t=>t.function?.name)
      while(index<plan.cases.length) {
        const c=plan.cases[index],row=report.results[index++]
        const name=prefix+c.tool
        row.visible=names.includes(name)
        if(!row.visible) {row.code='NOT_VISIBLE';continue}
        check(names.filter(n=>n===name).length===1,'TOOL_COLLISION')
        pending={c,row,id:'call_'+(++sent),phase:'issued'}
        row.code='NOT_RETURNED'
        return {tool_calls:[{index:0,id:pending.id,type:'function',function:{name,arguments:JSON.stringify(c.args)}}]}
      }
      finished=true
      return {content:'Done'}
    }
  }
}
