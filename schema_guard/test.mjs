import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {checkFiles} from './check.mjs'

const cwd=fileURLToPath(new URL('./',import.meta.url))
const read=path=>JSON.parse(readFileSync(join(cwd,path),'utf8'))
const pages=read('demo/pages.json'),calls=read('demo/calls.json')
const guard=(a,b,c)=>checkFiles(JSON.stringify(a),JSON.stringify(b),c)
const tool=(outputSchema,name='lookup')=>({name,outputSchema})
const invoke=(schema,data)=>guard({tools:[tool(schema)]},{structuredContent:data,content:[]},'lookup').results[0]
const cli=(...args)=>spawnSync(process.execPath,['cli.mjs',...args],{cwd,encoding:'utf8',timeout:15000})

test('retains both pages across alternating calls and catches first-page violations',()=>{
  const result=guard(pages,calls)
  assert.deepEqual(result,read('demo/results/report.json'))
  assert.deepEqual(result.results.map(x=>x.page),[1,2,1,2,1])
  assert.deepEqual(result.results.map(x=>x.status),['PASS','PASS','FAIL','FAIL','FAIL'])
  assert.equal(result.results[2].keyword,'type')
  assert.equal(result.results[3].depth,3)
  assert.equal(result.results[4].code,'TOOL_ERROR')
})
test('JSON-RPC pages and replies, missing structured output and transport errors',()=>{
  const wrap=(result,id)=>({jsonrpc:'2.0',result,id})
  const data=[{tool:'get_inventory',result:wrap(calls[0].result,1)},
    {tool:'get_inventory',result:{content:[{type:'text',text:'{}'}]}},
    {tool:'get_inventory',result:{jsonrpc:'2.0',id:3,error:{code:-32602,message:'synthetic private'}}},
    {tool:'unknown',result:{content:[]}},
    {tool:'get_inventory',result:{content:[],structuredContent:[]}}]
  const report=guard(pages.map(wrap),data)
  assert.deepEqual(report.results.map(x=>x.code),['VALID','MISSING_STRUCTURED_CONTENT','RPC_ERROR','UNKNOWN_TOOL','INVALID_STRUCTURED_CONTENT'])
})
test('inspect snapshot input, repeated schema IDs, private metadata and missing contract',()=>{
  const secret='never-expose-this'
  const entries=['alpha','beta'].map((name,i)=>tool({$id:'https://example.invalid/shared',type:'object',required:[secret],properties:{[secret]:{const:i}}},name))
  const data={format:'mcp-inspect/1',ok:true,tools:[...entries,{name:'none'}]}
  const rows=data.tools.map(x=>({tool:x.name,result:{content:[],structuredContent:{[secret]:0}}}))
  const report=guard(data,rows)
  assert.deepEqual(report.results.map(x=>x.code),['VALID','SCHEMA_MISMATCH','NO_SCHEMA'])
  assert.doesNotMatch(JSON.stringify(report),/never-expose-this|alpha|beta|example.invalid|https:/)
})
test('draft-07, 2019-09 and 2020-12 validate formats, local references and branch conditions',()=>{
  const uris=['http://json-schema.org/draft-07/schema#','https://json-schema.org/draft/2019-09/schema','https://json-schema.org/draft/2020-12/schema']
  const tools=uris.map(($schema,i)=>tool({$schema,type:'object',required:['date','id'],
    properties:{date:{type:'string',format:'date'},id:{oneOf:[{type:'number'},{type:'string'}]}},
    additionalProperties:false},'check'+i))
  const rows=tools.flatMap(t=>['2026-12-21','2026-02-30'].map(date=>({tool:t.name,result:{content:[],structuredContent:{date,id:3}}})))
  const output=guard({tools},rows)
  assert.deepEqual(output.results.map(x=>x.keyword??x.code),['VALID','format','VALID','format','VALID','format'])
})
test('local-only references and unsupported dialects fail without remote lookups',()=>{
  assert.equal(invoke({type:'object',properties:{field:{$ref:'https://example.invalid/schema'}}},{}).code,'EXTERNAL_REF')
  assert.equal(invoke({type:'object',$schema:'https://example.invalid/unknown'},{}).code,'UNSUPPORTED_DIALECT')
  assert.equal(invoke({type:'object',$async:true},{}).code,'ASYNC_SCHEMA')
  assert.equal(invoke({type:'object',properties:{x:{unsupportedKeyword:true}}},{}).code,'SCHEMA_COMPILE_ERROR')
})
test('reject partial, ambiguous and oversized inputs before reporting a pass',()=>{
  assert.throws(()=>guard(pages[0],calls),/INCOMPLETE_PAGES/)
  assert.throws(()=>guard([{...pages[0]}, {...pages[1],tools:pages[0].tools}],calls),/DUPLICATE_TOOL/)
  assert.throws(()=>guard(pages,Array(201).fill(calls[0])),/CALL_COUNT/)
  assert.throws(()=>checkFiles('{"tools":[],"tools":[]}','[]'),/DUPLICATE_KEY/)
  assert.throws(()=>checkFiles(' '.repeat(2097153),'[]'),/CATALOG_LIMIT/)
  assert.throws(()=>checkFiles('[]'.repeat(2),'[]'),/INVALID_DOCUMENT/)
})
test('CLI single-response mode, no raw values, no overwrite and stable failure exit codes',t=>{
  const dir=mkdtempSync(join(cwd,'tmp-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file=join(dir,'private.json'),out=join(dir,'result')
  writeFileSync(file,JSON.stringify(calls[0].result))
  const flags=['--catalog','demo/pages.json','--tool','get_inventory','--result',file,'--out',out]
  const checked=cli(...flags)
  assert.equal(checked.status,0)
  assert.doesNotMatch(checked.stdout+checked.stderr,/get_inventory|860|private|元|value/)
  assert.equal(cli(...flags).status,2)
  assert.equal(cli('--demo','--json').status,1)
  assert.equal(cli('--catalog','demo/pages.json','--tool','unknown','--result',file).status,3)
  const failed=cli('--catalog','private-example.json','--calls','demo/calls.json')
  assert.equal(failed.status,2)
  assert.doesNotMatch(failed.stderr,/private-example/)
})

test('actual local copper stdio pages expose the same inventory type mismatch after page two',()=>{
  const rpc=(id,method,params)=>JSON.stringify({jsonrpc:'2.0',id,method,params})
  const lines=[
    rpc(1,'initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'schema-guard-test',version:'1'}}),
    rpc(undefined,'notifications/initialized'),
    rpc(2,'tools/list',{}),rpc(3,'tools/list',{cursor:'second'}),
    rpc(4,'tools/call',{name:'get_inventory',arguments:{}}),
    rpc(5,'tools/call',{name:'get_indicator_history',arguments:{days:3}}),
    rpc(6,'tools/call',{name:'get_shipment',arguments:{}})
  ]
  for(const faulty of [false,true]) {
    const server=spawnSync(process.execPath,['../acceptance/server.mjs',...(faulty?['--faulty']:[])],{
      cwd,env:{},input:lines.join('\n')+'\n',encoding:'utf8',timeout:5000
    })
    assert.equal(server.status,0)
    const [,one,two,inventory,history,shipment]=server.stdout.trim().split('\n').map(x=>JSON.parse(x))
    const result=guard([one,two],[{tool:'get_inventory',result:inventory},{tool:'get_indicator_history',result:history},{tool:'get_shipment',result:shipment}])
    assert.equal(result.tools,8)
    assert.equal(result.pageCount,2)
    assert.deepEqual(result.results.map(x=>x.code),faulty?['SCHEMA_MISMATCH','VALID','TOOL_ERROR']:['VALID','VALID','VALID'])
    if(faulty) assert.equal(result.results[0].keyword,'type')
  }
})
