import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { analyze, inspect, redact } from '../inspect.mjs'
import { diff } from '../diff.mjs'
import { render } from '../render.mjs'

const root = new URL('../',import.meta.url)
const command = [process.execPath,fileURLToPath(new URL('../demo.mjs',import.meta.url))]
const cli = (...args) => spawnSync(process.execPath,['cli.mjs',...args], { cwd:root, encoding:'utf8', timeout:5000 })
const secret = 'abc-private-value'
async function fixture(t, handler) {
  const server = createServer(async (req,res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    handler(req,res,text && JSON.parse(text))
  })
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve))
  t.after(() => { server.close(); server.closeAllConnections() })
  return 'http://127.0.0.1:' + server.address().port + '/mcp'
}
test('resources, templates, prompts and server instructions without a tool capability',async t => {
  const url = await fixture(t,(req,res,msg) => {
    assert.equal(req.headers['x-api-key'],secret)
    if (!msg.id) return res.writeHead(202).end()
    const result = {
      initialize:{ protocolVersion:'2025-11-25', serverInfo:{ name:'docs',version:'1' }, capabilities:{ resources:{}, prompts:{} }, instructions:'Use '+secret },
      'resources/list':msg.params.cursor ? { resources:[{ uri:'app://docs/2' }] } : { resources:[{uri:'app://docs/1?token='+secret}],nextCursor:secret },
      'resources/templates/list':{ resourceTemplates:[{ uriTemplate:'app://docs/{id}' }] },
      'prompts/list':{ prompts:[{ name:'summarize' }] }
    }[msg.method]
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({ jsonrpc:'2.0', id:msg.id, result }))
  })
  const r = await inspect({url,header:{name:'X-API-Key',value:secret}})
  assert.ok(r.ok)
  assert.equal(r.resources.length,2)
  assert.equal(r.resourceTemplates.length,1)
  assert.equal(r.prompts.length,1)
  assert.equal(r.steps.length,6)
  assert.equal(r.tools.length,0)
  assert.ok(!JSON.stringify(r).includes(secret))
})
test('Bearer metadata is identified without copying the challenge',async t => {
  const url = await fixture(t,(_,res) => res.writeHead(401,{'WWW-Authenticate':'Bearer resource_metadata="https://example.org/oauth?secret='+secret+'"'}).end(secret))
  const r = await inspect({url})
  assert.equal(r.ok,false)
  assert.equal(r.auth.status,'AUTHENTICATION_REQUIRED')
  assert.equal(r.auth.scheme,'Bearer')
  assert.equal(r.auth.resourceMetadataAdvertised,true)
  assert.ok(!(render(r)+JSON.stringify(r)).includes(secret))
  assert.throws(() => diff(r,r))
})
test('redaction protects common secret fields, userinfo, query strings and bearer credentials', () => {
  const r = redact({ accessToken:secret, cookie:secret, authorization:secret, client_secret:secret, instructions:'Bearer '+secret,
    uri:'https://u:'+secret+'@example.org/a?session='+secret, description:'password='+secret })
  assert.ok(!JSON.stringify(r).includes(secret))
})
test('duplicate names and broken nested schemas are errors, descriptions are advisories', () => {
  const tool = { name:'get_data', inputSchema:{type:'object',properties:{key:{type:'bad'}}}, outputSchema:{type:'array'} }
  const analysis = analyze([tool,tool],'2025-06-18')
  for (const code of ['P008','P009','P010']) assert.ok(analysis.issues.some(x => x.level === 'error' && x.code === code))
  assert.ok(analysis.issues.some(x => x.level === 'advisory' && x.code === 'DESCRIPTION'))
})
test('input narrowing and output widening break callers, inverse directions preserve them', async () => {
  const a = await inspect({command})
  const tool = a.tools[0]
  tool.outputSchema = structuredClone(tool.inputSchema)
  tool.outputSchema.properties.a.type = 'integer'
  tool.inputSchema.properties.a.enum = [1,2]
  const b = structuredClone(a)
  b.tools[0].inputSchema.properties.a.enum = [1]
  b.tools[0].outputSchema.properties.a.type = 'number'
  assert.equal(diff(a,b).counts.breaking,2)
  assert.equal(diff(b,a).counts.breaking,0)
  b.tools[0].inputSchema.required.push('c')
  b.tools[0].outputSchema.required.pop()
  assert.equal(diff(a,b).counts.breaking,4)
  assert.equal(diff(a,a).changes.length,0)
})
test('removing a tool or subscription flag breaks contracts and description changes require review',async () => {
  const a = await inspect({command})
  a.capabilities.tools.listChanged = true
  const b = structuredClone(a)
  b.capabilities.tools.listChanged = false
  b.tools[0].description = 'https://example.invalid/untrusted'
  const r = diff(a,b)
  assert.equal(r.counts.breaking,1)
  assert.equal(r.counts.review,1)
  assert.ok(!render(r,true).includes('example.invalid'))
  b.tools = []
  assert.equal(diff(a,b).counts.breaking,2)
})
test('CLI emits snapshots and repair documents, rejects incomplete input and refuses writes over existing files',async t => {
  const dir = await mkdtemp(fileURLToPath(new URL('./snap-',import.meta.url)))
  t.after(() => rm(dir,{recursive:true,force:true}))
  const a = join(dir,'a'), b = join(dir,'b'), out = join(dir,'out')
  const server = ['--',process.execPath,'../acceptance/server.mjs']
  assert.equal(cli('inspect','--out',a,...server).status,0)
  assert.equal(cli('inspect','--out',b,...server,'--faulty').status,0)
  assert.equal(cli('inspect','--out',a,...server).status,2)
  const compare = cli('diff',a+'.json',b+'.json','--out',out,'--json')
  assert.equal(compare.status,0)
  assert.equal(JSON.parse(compare.stdout).counts.review,2)
  assert.match(await readFile(out+'.Fix.md','utf8'),/get_indicator_metadata.description/)
  assert.equal(cli('diff',a+'.json',out+'.json').status,2)
  assert.equal(cli('inspect','--call','add',...server).status,2)
})

test('offer a specific supported protocol and record what the service negotiated',async()=>{
 const command=[process.execPath,fileURLToPath(new URL('../../acceptance/server.mjs',import.meta.url))]
 const report=await inspect({command,protocol:'2025-06-18'})
 assert.equal(report.offered,'2025-06-18')
 assert.equal(report.protocol,report.offered)
 assert.equal(report.tools.length,8)
 await assert.rejects(inspect({command,protocol:'wrong'}),/VERSION/)
 const older=cli('inspect','--json','--protocol','2025-03-26','--',...command)
 assert.equal(older.status,0)
 assert.equal(JSON.parse(older.stdout).offered,'2025-03-26')
 assert.equal(JSON.parse(older.stdout).protocol,'2025-11-25')
})
