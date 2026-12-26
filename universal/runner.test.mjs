import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { run } from './runner.mjs'
import { validate, evaluate, PlanError } from './plan.mjs'
const root = fileURLToPath(new URL('./',import.meta.url))
const build = JSON.parse(await readFile(join(root,'build.json')))
const secret = 'secret-12345'
async function launch(port,faulty) {
  const child = spawn(process.execPath,['../acceptance/server.mjs','--port',String(port),...(faulty ? ['--faulty'] : [])],{cwd:root,env:{}})
  const endpoint = await Promise.race([once(child.stdout,'data').then(([data]) => String(data).trim()),once(child,'exit').then(() => {throw Error('Server startup failed')})])
  return {endpoint,async close() { const exit = once(child,'exit'); child.kill(); await exit }}
}
async function cli(...args) {
  const child = spawn(process.execPath,['run.mjs',...args],{cwd:root,env:{}})
  let stdout = ''
  child.stdout.on('data',b => {stdout+=b})
  const [status] = await once(child,'exit')
  return {status,stdout}
}
test('actual Streamable HTTP normal, injected faults, restored baseline, private reports',async t => {
  const dir = await mkdtemp(join(root,'test-'))
  t.after(() => rm(dir,{recursive:true,force:true}))
  let port = 0, previous
  const path = join(dir,'plan.json')
  const reports = []
  for (const [i,faulty] of [false,true,false].entries()) {
    const server = await launch(port,faulty)
    try {
      port = new URL(server.endpoint).port
      await writeFile(path,JSON.stringify({...build,endpoint:server.endpoint}))
      const out = join(dir,'run'+i)
      const args = [path,'--out',out,...(previous ? ['--baseline',previous] : [])]
      const result = await cli(...args)
      assert.equal(result.status,faulty ? 1 : 0,result.stdout)
      previous = join(out,'report.json')
      const r = JSON.parse(await readFile(previous))
      reports.push(r)
      assert.equal(r.counts.PASS,faulty ? 5 : 10)
      assert.equal(r.calls,10)
      assert.ok(r.complete)
      assert.equal(r.results.at(-1).code,'RPC_-32602')
      if (faulty) {
        assert.equal(r.results.filter(x => x.change === 'REGRESSION').length,5)
        assert.match(await readFile(join(out,'Fix.md'),'utf8'),/durations\.2\.value/)
        assert.equal(r.results.find(x => x.id === 'submitted').code,'TIMEOUT')
        assert.ok(r.results.find(x => x.id === 'metadata').definitionChanged)
      }
      assert.equal((await cli(...args)).status,2)
    } finally { await server.close() }
  }
  assert.equal(reports[2].results.filter(x => x.change === 'RECOVERED').length,5)
  await writeFile(path,JSON.stringify({...build,timeoutMs:900}))
  assert.equal((await cli(path,'--out',join(dir,'mismatch'),'--baseline',previous)).status,2)
})
test('fails closed on bad authorization, endpoint, tool names, mixed outcomes and invalid rules',() => {
  for (const edits of [
    {authorizeReadOnly:false},{endpoint:'http://example.invalid/mcp'},{endpoint:'https://u:p@example.org'},
    {endpoint:'https://example.org/?key=bad'},{allowedTools:[]},{allowedTools:[...build.allowedTools,'deleteAccount']},
    {cases:[{...build.cases[0],toolError:true}]},{cases:[{...build.cases[0],expect:[{path:'x',minimum:1}]}]},
    {cases:[build.cases[0],build.cases[0]]},{timeoutMs:Infinity}
  ]) assert.throws(() => validate({...build,...edits}),PlanError)
})
test('JSON paths use strict types, own properties and non-vacuous wildcards',() => {
  assert.ok(evaluate({a:[{b:1},{b:3}]},{path:'a.*.b',min:1,max:3},0).ok)
  for (const a of [[],[{}],[{b:'2'}],[{b:4}]]) assert.ok(!evaluate({a},{path:'a.*.b',min:1,max:3},0).ok)
  assert.ok(!evaluate({},{path:'toString',type:'string'},0).ok)
  assert.ok(evaluate('ok',{path:'$',contains:'ok'},0).ok)
})
async function fixture(t,handler) {
  const server = createServer(async(req,res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    const msg = JSON.parse(text)
    if (!msg.id) return res.writeHead(202).end()
    const result = msg.method === 'initialize' ? {
      serverInfo:{name:secret,version:'1'},capabilities:{tools:{}},protocolVersion:'2025-11-25'
    } : handler(msg,req)
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({jsonrpc:'2.0',id:msg.id,result}))
  })
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve))
  t.after(() => {server.close();server.closeAllConnections()})
  return 'http://127.0.0.1:'+server.address().port+'/mcp'
}
test('conflicting annotations and missing tools block all calls',async t => {
  const endpoint = await fixture(t,msg => {
    assert.equal(msg.method,'tools/list')
    return {tools:[{name:'get_duration',inputSchema:{type:'object'},annotations:{destructiveHint:true}}]}
  })
  const r = await run({...build,endpoint})
  assert.equal(r.counts.BLOCKED,10)
  assert.equal(r.results[0].code,'READ_ONLY_CONFLICT')
  assert.equal(r.calls,0)
  assert.equal(r.complete,false)
})
test('bearer, input, output, errors, descriptions and expectations stay out of evidence',async t => {
  const endpoint = await fixture(t,(msg,req) => {
    assert.equal(req.headers.authorization,'Bearer '+secret)
    if (msg.method === 'tools/list') return {tools:[{name:'get_duration',inputSchema:{type:'object'},description:secret}]}
    return {isError:msg.params.arguments.fail,content:[{type:'text',text:secret}]}
  })
  const plan = {...build,endpoint,cases:[
    {id:'a',tool:'get_duration',args:{q:secret},expect:[{path:'$',equals:secret}]},
    {id:'b',tool:'get_duration',args:{fail:true},toolError:true}
  ]}
  const r = await run(plan,{token:secret})
  assert.ok(r.ok)
  assert.ok(!JSON.stringify(r).includes(secret))
})
test('total budget stops additional calls and records remaining cases as blocked', async t => {
  const server = createServer((req,res) => { req.resume() })
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve))
  t.after(() => {server.close();server.closeAllConnections()})
  const report = await run({...build,endpoint:'http://127.0.0.1:'+server.address().port+'/mcp',timeoutMs:150,budgetMs:150})
  assert.equal(report.error,'BUDGET')
  assert.equal(report.calls,0)
  assert.equal(report.counts.BLOCKED,10)
  assert.equal(report.ok,false)
})
test('auth errors do not expose challenge data and stop calls',async t => {
  const server = createServer((req,res) => {req.resume();res.writeHead(401,{'WWW-Authenticate':'Bearer realm='+secret}).end(secret)})
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve))
  t.after(() => {server.close();server.closeAllConnections()})
  const report = await run({...build,endpoint:'http://127.0.0.1:'+server.address().port+'/mcp'},{token:secret})
  assert.equal(report.error,'HTTP_401')
  assert.equal(report.calls,0)
  assert.ok(!JSON.stringify(report).includes(secret))
})

test('a bound plan requests its reviewed protocol and stops before a call on negotiated drift',async t=>{
 const fixture=await launch(0,false)
 t.after(()=>fixture.close())
 const plan=JSON.parse(await readFile(join(root,'../monitor/example/plan.json')))
 plan.endpoint=fixture.endpoint
 plan.binding.protocol='2025-06-18'
 const good=await run(plan)
 assert.equal(good.protocol,'2025-06-18')
 assert.equal(good.counts.PASS,3)
 plan.binding.protocol='2025-03-26'
 const blocked=await run(plan)
 assert.equal(blocked.error,'PROTOCOL_CHANGED')
 assert.equal(blocked.calls,0)
})
