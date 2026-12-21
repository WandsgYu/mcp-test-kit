// Only synthetic sessions created by this script. Never log either capability.
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
const origin='https://mcpservertest.com'
async function post(path,data,status=200){
 const res=await fetch(origin+path,{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
   headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(data)})
 assert.equal(res.status,status)
 return status===200||status===201?res.json():undefined
}
export async function session(layout,fn){
 const s=await post('/pulse/start',{layout},201)
 try{
   assert.match(s.path,/^\/pulse\/[a-f0-9]{48}\/mcp$/)
   const status=()=>post('/pulse/status',{read:s.read})
   await post('/pulse/status',{read:s.path.split('/')[2]},404)
   await fn({url:origin+s.path,code:s.code,status,call:(body,status)=>post(s.path,body,status)})
 }finally{
   await post('/pulse/end',{read:s.read})
   await post('/pulse/status',{read:s.read},404)
   await post(s.path,{method:'ping',jsonrpc:'2.0',id:1},404)
 }
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 for(const layout of ['paged','single'])await session(layout,async({call,code,status})=>{
   let id=0
   async function rpc(method,params={}){
     const r=await call({jsonrpc:'2.0',id:++id,method,params})
     assert.equal(r.id,id)
     return r.result
   }
   await rpc('initialize',{protocolVersion:'2025-11-25',clientInfo:{name:'mcp-test-site',version:'1.0'},capabilities:{}})
   await call({jsonrpc:'2.0',method:'notifications/initialized'},202)
   let list=await rpc('tools/list')
   if(layout==='paged'){
     assert.equal(list.tools.length,1)
     list=await rpc('tools/list',{cursor:list.nextCursor})
   }
   assert.equal(list.tools.at(-1).name,'read_probe_code')
   const reply=await rpc('tools/call',{name:'read_probe_code',arguments:{}})
   assert.ok(reply.structuredContent.code===code)
   const view=await status()
   assert.deepEqual([view.hello,view.first,view.second,view.calls],[1,1,Number(layout==='paged'),1])
   console.log(layout,view.count,'events; code matched')
 })
}
