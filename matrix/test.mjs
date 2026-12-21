import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {fingerprint} from '../engine/probe.mjs'
import {bindCatalog} from '../universal/binding.mjs'
import {budget,execute,validate} from './run.mjs'
import {summarize,status} from './summary.mjs'

const plan=JSON.parse(readFileSync(new URL('../monitor/example/plan.json',import.meta.url)))
const opts={selected:['pi','sdk'],endpoint:plan.endpoint,maxCalls:6,maxPosts:26,authorized:true}
test('reject mismatched environment, plan and budget before launch',()=>{
  assert.equal(validate(plan,opts).length,64)
  for(const patch of [{authorized:false},{selected:[]},{selected:['pi','pi']},{selected:['a','sdk']},{maxCalls:5},{maxCalls:7},{maxPosts:4},{endpoint:'https://private.invalid/'},{maxPosts:Infinity}]){
    assert.throws(()=>validate(plan,{...opts,...patch}))
  }
  assert.throws(()=>validate({...plan,version:1},opts))
})
test('quota refuses the next POST before a tool attempt',()=>{
  const meter=budget(1,3)
  meter.spend('initialize')
  meter.spend('tools/call')
  assert.throws(()=>meter.spend('tools/call'),/CALL_LIMIT/)
  meter.spend('tools/list')
  assert.throws(()=>meter.spend('tools/list'),/POST_LIMIT/)
  assert.deepEqual(meter.usage,{calls:1,posts:3})
})
test('invisible, interrupted, discrepant and skipped sessions stay distinct',()=>{
  const r={client:'pi',requests:1,results:[{code:'NOT_VISIBLE',visible:false},{attempted:true,code:'BUDGET'}]}
  const m=summarize([r],['pi','codex'],2)
  assert.deepEqual(m.cells,[['HIDDEN'],['INTERRUPTED']])
  assert.deepEqual(m.skipped,['codex'])
  assert.equal(m.planned,4)
  assert.equal(m.ok,false)
  assert.equal(status({server:{code:'OK'},client:{code:'ASSERTION'}}),'CLIENT')
  assert.equal(status({server:{code:'ASSERTION'},client:{code:'OK'}}),'SERVER')
})
test('different server channels fail the matrix even if the selected client passes',()=>{
  const r={client:'sdk',requests:5,ok:true,results:[{case:1,attempted:true,visible:true,code:'OK',server:{code:'OK',failed:[]},serverText:{code:'ASSERTION',failed:[1]},client:{code:'OK',failed:[]}}]}
  const m=summarize([r],['sdk'],1)
  assert.equal(m.totals.passed,1)
  assert.equal(m.ok,false)
  assert.deepEqual(m.channelIssues,[{case:1,client:'sdk'}])
})

const mac={skip:process.platform!=='darwin'||process.env.MCPTEST_LOCAL_MATRIX!=='1'}
const secret='SYNTHETIC_LOCAL_ONLY_382917'
async function fixture(t,mode){
  const seen=[]
  const protocolVersion='2025-11-25',serverInfo={name:'test-stock',version:'1'}
  const tool={name:'get_stock',description:'Check warehouse inventory',annotations:{readOnlyHint:true},inputSchema:{type:'object',properties:{product:{type:'string'}},required:['product']}}
  if(mode==='schema')tool.outputSchema={type:'object',properties:{stock:{type:'number'}},required:['stock']}
  const s=createServer(async(req,res)=>{
    let raw=''
    for await(const chunk of req)raw+=chunk
    const {id,method}=JSON.parse(raw)
    seen.push({method,token:req.headers.authorization==='Bearer '+secret})
    if(mode==='denied')return res.writeHead(403).end()
    if(method==='notifications/initialized')return res.writeHead(202).end()
    const result=method==='initialize'?{serverInfo,protocolVersion,capabilities:{tools:{}}}:method==='tools/list'?{tools:[tool]}:
      {structuredContent:{stock:mode==='schema'&&seen.filter(x=>x.method==='tools/call').length===2?'98765':98765},content:[{type:'text',text:mode==='echo'?secret:'{"stock":98765}'}]}
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({jsonrpc:'2.0',id,result}))
  }).listen(0,'127.0.0.1')
  await once(s,'listening')
  t.after(()=>{s.closeAllConnections();s.close()})
  const endpoint='http://127.0.0.1:'+s.address().port+'/mcp'
  const p={...plan,binding:bindCatalog(protocolVersion,serverInfo,[[tool.name,fingerprint(tool)]]),endpoint,allowedTools:[tool.name],
    cases:[{id:'stock',tool:tool.name,args:{product:'private-sample'},expect:[{path:'stock',equals:98765}]}]}
  return {p,seen,options:{authorized:true,selected:['codex','claude','sdk'],endpoint,token:secret,maxCalls:3,maxPosts:15}}
}
for(const mode of ['ok','denied','echo','limit'])test('native drivers · local synthetic bearer · '+mode,mac,async t=>{
  const {p,seen,options}=await fixture(t,mode)
  if(mode==='limit'){options.selected=['codex'];options.maxCalls=1;options.maxPosts=4}
  const data=await execute(p,options,()=>{})
  assert.ok(seen.every(x=>x.token))
  assert.equal(seen.length,data.summary.posts)
  assert.equal(data.summary.calls,seen.filter(x=>x.method==='tools/call').length)
  assert.doesNotMatch(JSON.stringify(data),/SYNTHETIC_LOCAL|private-sample|get_stock|127\.0\.0\.1/)
  if(mode==='ok'){
    assert.equal(data.summary.totals.passed,3)
    assert.equal(data.summary.ok,true)
  }else{
    assert.equal(data.reports.length,1)
    assert.equal(data.summary.ok,false)
    assert.equal(data.summary.calls,mode==='echo'?1:0)
    assert.equal(data.reports[0].error,({denied:'HTTP_403',echo:'CREDENTIAL_ECHO',limit:'POST_LIMIT'})[mode])
  }
})
test('Python SDK records the exact rejected call and leaves remaining calls untouched',mac,async t=>{
  const {p,seen,options}=await fixture(t,'schema')
  options.selected=['sdk']
  p.cases=[p.cases[0],{...p.cases[0],id:'wrong'},{...p.cases[0],id:'blocked'}]
  const data=await execute(p,options,()=>{})
  const [r]=data.reports
  assert.deepEqual(r.results.map(x=>x.client?.code),['OK','OUTPUT_SCHEMA',undefined])
  assert.deepEqual(r.results.map(x=>x.attempted),[true,true,false])
  assert.equal(seen.filter(x=>x.method==='tools/call').length,2)
  assert.equal(data.summary.totals.passed,1)
  assert.equal(r.error,'OUTPUT_SCHEMA')
})
