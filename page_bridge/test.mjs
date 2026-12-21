import test from 'node:test'
import assert from 'node:assert/strict'
import {openBridge,review} from './bridge.mjs'
import {fixture,example,options,session} from './fixture.mjs'
import {service,task,tool,result} from '../inventory_lab/fixture.mjs'
import {bindCatalog} from '../universal/binding.mjs'
import {fingerprint} from '../engine/probe.mjs'

const raw=(url,body,headers={})=>fetch(url,{method:'POST',body,headers:{'content-type':'application/json',...headers}})
const rpc=async({url},method,params={},id=1)=>{
  const res=await raw(url,JSON.stringify({jsonrpc:'2.0',method,params,id:id===null?undefined:id}))
  if(id===null){assert.equal(res.status,202);return}
  assert.equal(res.status,200)
  const value=await res.json()
  assert.equal(value.id,id)
  return value
}
async function init(b){
  assert.equal((await rpc(b,'initialize',{protocolVersion:'2025-11-25'})).result.serverInfo.name,'mcp-page-bridge')
  await rpc(b,'notifications/initialized',{},null)
  return (await rpc(b,'tools/list')).result
}
const call=(b,c)=>rpc(b,'tools/call',{name:c.tool,arguments:c.args})

test('approval binds the plan, endpoint, delivery, layout and upstream limit before any network request',async()=>{
  const p=example(),o=options(p)
  for(const change of [{delivery:'values'},{layout:'paged'},{pages:5},{endpoint:'https://example.org/'}]){
    await assert.rejects(openBridge(p,{...o,...change}),/APPROVAL|ENDPOINT/)
  }
  p.cases[2].args.days=2
  await assert.rejects(openBridge(p,o),/APPROVAL/)
  p.cases.push({...p.cases[0],id:'C04'})
  assert.throws(()=>review(p,o),/DUPLICATE/)
})
test('limits are applied per scan before the next upstream POST',()=>fixture(async p=>{
  await assert.rejects(openBridge(p,options(p,{pages:1})),/PAGE_LIMIT/)
}))
test('flat checks keep data local and serialize concurrent calls',()=>session(async(b,p)=>{
  const page=await init(b)
  assert.deepEqual(page.tools.map(t=>t.name).sort(),p.allowedTools)
  assert.ok(page.tools.every(t=>!t.outputSchema))
  assert.equal(page.nextCursor,undefined)
  const replies=await Promise.all(p.cases.map(c=>call(b,c)))
  assert.deepEqual(replies.map(x=>x.result),[1,2,3].map(n=>({content:[{type:'text',text:JSON.stringify({case:n,verdict:'PASS'})}]})))
  const r=await b.close()
  assert.equal(r.completed,true)
  assert.deepEqual(r.scans.map(x=>x.pages),[2,2,2,2])
  assert.equal(r.requests,13)
  assert.doesNotMatch(JSON.stringify(r),/get_inventory|72150|127\.0\.0\.1|Copper Exchange/)
  await assert.rejects(fetch(b.url))
}))
test('paged delivery returns a local cursor and the exact matching values',()=>session(async(b,p)=>{
  const page=await init(b)
  assert.equal(page.tools.length,2)
  assert.notEqual(page.nextCursor,'second')
  const second=await rpc(b,'tools/list',{cursor:page.nextCursor})
  assert.equal(second.result.tools[0].name,p.cases[2].tool)
  assert.equal((await call(b,p.cases[1])).result.structuredContent.value,860)
  assert.equal((await rpc(b,'tools/list',{cursor:'second'})).error.code,-32602)
},{layout:'paged',delivery:'values'}))
test('calls outside the reviewed scope never reach the service',()=>session(async(b,p)=>{
  assert.equal((await call(b,p.cases[1])).error.code,-32602)
  await init(b)
  for(const c of [{tool:'get_arrival',args:{}},{tool:'get_indicator_history',args:{days:4}},{tool:'get_inventory',args:null}]){
    assert.equal((await call(b,c)).error.code,-32602)
  }
  assert.equal((await rpc(b,'resources/read')).error.code,-32601)
  await rpc(b,'tools/call',{name:'get_price',arguments:{}},null)
  assert.equal(b.snapshot().requests,4)
  const pair=await Promise.all([1,2].map(()=>call(b,p.cases[0])))
  assert.equal(pair.filter(x=>x.result).length,1)
  assert.equal(pair.filter(x=>x.error).length,1)
  assert.equal(b.snapshot().requests,7)
}))
test('reject wrong path, browser origins and ambiguous bodies',()=>session(async b=>{
  assert.equal((await raw(b.url,'{}',{origin:'https://example.test'})).status,405)
  assert.equal((await raw(b.url+'/extra','{}')).status,405)
  assert.equal((await raw(b.url,'{"id":1,"id":2}')).status,400)
  assert.equal((await raw(b.url,'{"id":99999999999999999}')).status,400)
  assert.equal(b.snapshot().requests,4)
}))
async function inventory(mode,change,fn){
  const info={name:'stock',version:'1.0.0'}
  let lists=0
  const server=await service(mode,{mcp(body){
    switch(body.method){
      case 'initialize':return {protocolVersion:'2025-11-25',capabilities:{tools:{}},serverInfo:info}
      case 'tools/list':return {tools:[++lists>1&&change?{...tool,description:'changed'}:tool]}
      case 'tools/call':return result(mode)
    }
  }})
  try{
    const p=example()
    p.endpoint=server.url
    p.allowedTools=[task.tool]
    p.cases=[{id:'stock',...task}]
    p.binding=bindCatalog('2025-11-25',info,[[task.tool,fingerprint(tool)]])
    const b=await openBridge(p,options(p,{pages:1}))
    try{await init(b);await fn(b,server)}finally{await b.close()}
  }finally{server.api.dispose()}
}
test('stop on definition drift before any tool call',()=>inventory('baseline',true,async(b,s)=>{
  assert.equal((await call(b,task)).error.code,-32001)
  assert.equal(s.trace.includes('tools/call'),false)
  assert.equal((await b.close()).results[0].attempted,false)
}))
test('an outdated text block fails even if the structured value passes',()=>inventory('staleText',false,async b=>{
  assert.equal(JSON.parse((await call(b,task)).result.content[0].text).verdict,'CHECK')
  const report=await b.close()
  assert.equal(report.results[0].server.code,'OK')
  assert.equal(report.results[0].serverText.code,'ASSERTION')
  assert.equal(report.completed,false)
}))
