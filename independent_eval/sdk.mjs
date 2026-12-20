// Deliberately fixed synthetic target. No external URL, command or credentials accepted.
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StdioClientTransport, DEFAULT_INHERITED_ENV_VARS} from '@modelcontextprotocol/sdk/client/stdio.js'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import {AjvJsonSchemaValidator} from '@modelcontextprotocol/sdk/validation/ajv'
import {InitializedNotificationSchema,InitializeRequestSchema,InitializeResultSchema,McpError} from '@modelcontextprotocol/sdk/types.js'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {fileURLToPath} from 'node:url'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import assert from 'node:assert/strict'

const file=path=>fileURLToPath(new URL(path,import.meta.url))
const server=file('../acceptance/server.mjs')
const planFile=file('../monitor/example/plan.json')
const plan=JSON.parse(readFileSync(planFile,'utf8'))
const sha=path=>createHash('sha256').update(readFileSync(path)).digest('hex')
const info={name:'independent-copper-evaluation',version:'1.0.0'}
const options={timeout:5000}
const json=path=>JSON.parse(readFileSync(file(path),'utf8'))

function bounded(promise) {
  let timer
  return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('deadline')),5000)})])
    .finally(()=>clearTimeout(timer))
}

async function session(transport,faulty,exercise) {
  const args=[server,...(faulty?['--faulty']:[])]
  let child,raw
  const http=[]
  try {
    if(transport==='stdio') {
      const env=Object.fromEntries(DEFAULT_INHERITED_ENV_VARS.filter(k=>!['SYSTEMROOT','SYSTEMDRIVE','PATH'].includes(k)).map(k=>[k,'']))
      raw=new StdioClientTransport({command:process.execPath,args,env,stderr:'ignore'})
    } else {
      child=spawn(process.execPath,[...args,'--port','0'],{env:{},stdio:['ignore','pipe','ignore']})
      const [chunk]=await bounded(once(child.stdout,'data'))
      const endpoint=String(chunk).trim()
      assert.match(endpoint,/^http:\/\/127\.0\.0\.1:\d+\/mcp$/)
      raw=new StreamableHTTPClientTransport(new URL(endpoint),{
        fetch:async(target,init)=>{
          assert.equal(String(target),endpoint)
          const req=init.body?JSON.parse(init.body):null
          const entry={method:init.method,rpc:req?.method,protocol:new Headers(init.headers).get('mcp-protocol-version')}
          http.push(entry)
          const response=await fetch(target,{...init,redirect:'error',signal:AbortSignal.any([init.signal,AbortSignal.timeout(5000)].filter(Boolean))})
          entry.status=response.status
          return response
        }
      })
    }
    // A transparent public Transport adapter observes replies before Client validation.
    const traffic=[]
    const observed={
      async start() {
        raw.onmessage=(message,extra)=>{
          const pair=traffic.find(x=>x.id===message.id)
          if(pair)pair.response=structuredClone(message)
          observed.onmessage?.(message,extra)
        }
        raw.onclose=()=>observed.onclose?.()
        raw.onerror=error=>observed.onerror?.(error)
        await raw.start()
      },
      async send(message,opts) {
        traffic.push({id:message.id,method:message.method,params:structuredClone(message.params)})
        await raw.send(message,opts)
      },
      setProtocolVersion:version=>raw.setProtocolVersion?.(version),
      close:()=>raw.close()
    }
    return {transport,mode:faulty?'faulty':'normal',http,...await exercise(observed,traffic)}
  } finally {
    try { if(raw) await raw.close() }
    finally {
      if(child && child.exitCode===null) {
        const stopped=once(child,'exit')
        child.kill()
        await bounded(stopped)
      }
    }
  }
}

async function clientRun(transport,faulty) {
  return session(transport,faulty,async(wire,traffic)=>{
    const client=new Client(info)
    await client.connect(wire,options)
    const handshake=traffic[0]
    assert.equal(handshake.method,'initialize')
    assert.equal(traffic[1].method,'notifications/initialized')
    assert.ok(client.getServerCapabilities()?.tools)
    const validator=new AjvJsonSchemaValidator()
    const schemas=new Map(),pages=[],calls=[]
    async function invoke(name,args,phase,expect=[]) {
      const start=performance.now()
      const r={phase,name,args}
      let received
      try {
        received=await client.callTool({name,arguments:args},undefined,options)
        r.sdk=received.isError?'TOOL_ERROR':'RETURNED'
      } catch (error) {
        if(!(error instanceof McpError))throw error
        r.sdk='REJECTED'
        r.sdkCode=error.code
      }
      r.ms=+(performance.now()-start).toFixed(2)
      const rpc=traffic.at(-1)
      assert.equal(rpc.method,'tools/call')
      assert.equal(rpc.params.name,name)
      assert.deepEqual(rpc.params.arguments,args)
      assert.ok(rpc.response)
      const raw=rpc.response.result
      if(rpc.response.error) {
        r.serverCode=rpc.response.error.code
        r.outcome='SERVER_RPC_ERROR'
      } else {
        r.toolError=raw.isError===true
        if(raw.structuredContent) {
          r.outputSchemaValid=schemas.get(name)(raw.structuredContent).valid
          r.textMatches=isDeepStrictEqual(JSON.parse(raw.content[0].text),raw.structuredContent)
          r.structuredContent=raw.structuredContent
          r.checks=expect.map(rule=>{
            const value=rule.path.split('.').reduce((x,key)=>x?.[key],raw.structuredContent)
            const ok='equals' in rule?isDeepStrictEqual(value,rule.equals):Array.isArray(value)&&value.length===rule.length
            return {path:rule.path,ok}
          })
        }
        r.outcome=r.toolError?'TOOL_ERROR':!received?'CLIENT_REJECTION':!r.outputSchemaValid?'INVALID_OUTPUT':
          r.checks.some(x=>!x.ok)?'BUSINESS_MISMATCH':'VALID'
      }
      calls.push(r)
    }
    const page1=await client.listTools({},options)
    assert.ok(page1.nextCursor)
    function collect(page) {
      pages.push(page.tools.map(t=>t.name))
      for(const t of page.tools) {
        assert.equal(t.annotations.readOnlyHint,true)
        assert.ok(t.outputSchema)
        assert.ok(!schemas.has(t.name))
        schemas.set(t.name,validator.getValidator(t.outputSchema))
      }
    }
    collect(page1)
    await invoke('get_inventory',{},'after_page_1')
    const page2=await client.listTools({cursor:page1.nextCursor},options)
    assert.equal(page2.nextCursor,undefined)
    collect(page2)
    assert.equal(schemas.size,8)
    // Use exactly the three recorded synthetic cases. Never use plan.endpoint.
    assert.deepEqual(plan.cases.map(c=>[c.tool,c.args]),[['get_price',{}],['get_inventory',{}],['get_indicator_history',{days:3}]])
    for(const c of plan.cases)await invoke(c.tool,c.args,c.id,c.expect)
    await invoke('get_shipment',{},'execution_error')
    for(const days of [1,7,0,8])await invoke('get_indicator_history',{days},'days_'+days,[{path:'prices',length:days}])
    const relisted=await client.listTools({},options)
    assert.deepEqual(relisted.tools.map(t=>t.name),pages[0])
    await invoke('get_inventory',{},'after_page_1_again')
    await invoke('get_shipment',{},'execution_error_page_1')
    const ping=await client.ping(options)
    assert.deepEqual(ping,{})
    return {
      server:client.getServerVersion(),offered:handshake.params.protocolVersion,negotiated:handshake.response.result.protocolVersion,
      initialized:{method:traffic[1].method,idAbsent:traffic[1].id===undefined,paramsAbsent:traffic[1].params===undefined},
      pages,outputSchemas:schemas.size,calls,ping:true
    }
  })
}

// Controlled previous-revision handshake using only public SDK Transport and schema APIs.
// Client.connect() always advertises the current revision, so keep this evidence separate.
async function previous(transport,revision,withParams) {
  return session(transport,false,async(wire,traffic)=>{
    const pending=new Map(),unsolicited=[]
    wire.onmessage=msg=>{
      const next=pending.get(msg.id)
      if(next){ pending.delete(msg.id);next(msg) }
      else unsolicited.push(msg.id??null)
    }
    await wire.start()
    async function request(message) {
      const wait=new Promise(resolve=>pending.set(message.id,resolve))
      await bounded(wire.send(message))
      return bounded(wait)
    }
    const init=InitializeRequestSchema.parse({method:'initialize',params:{protocolVersion:revision,clientInfo:info,capabilities:{}}})
    const response=await request({jsonrpc:'2.0',id:1,...init})
    const negotiated=InitializeResultSchema.parse(response.result).protocolVersion
    wire.setProtocolVersion(negotiated)
    const notification=InitializedNotificationSchema.parse({method:'notifications/initialized',...(withParams?{params:{}}:{})})
    await bounded(wire.send({jsonrpc:'2.0',...notification}))
    const ping=await request({jsonrpc:'2.0',id:2,method:'ping'})
    assert.deepEqual(ping.result,{})
    const list=await request({jsonrpc:'2.0',id:3,method:'tools/list',params:{}})
    return {offered:revision,negotiated,initialized:{method:traffic[1].method,paramsAbsent:traffic[1].params===undefined,
      idAbsent:traffic[1].id===undefined},unsolicited:unsolicited.length,ping:true,firstPage:list.result.tools.length}
  })
}
export async function audit() {
  const startedAt=new Date().toISOString()
  const runs=[],previousHandshakes=[]
  for(const transport of ['stdio','http']) {
    for(const faulty of [false,true]) runs.push(await clientRun(transport,faulty))
    for(const revision of ['2025-06-18','2025-03-26']) {
      for(const withParams of [false,true]) previousHandshakes.push(await previous(transport,revision,withParams))
    }
  }
  return {startedAt,finishedAt:new Date().toISOString(),node:process.version,platform:process.platform,arch:process.arch,
    sdk:json('./node_modules/@modelcontextprotocol/sdk/package.json').version,fixtureSha256:sha(server),sampleSha256:sha(planFile),
    runs,previousHandshakes}
}
