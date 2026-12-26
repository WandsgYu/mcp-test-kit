import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { server, init, discover, prompt, materialize } from './generate.mjs'

const sha256 = data => createHash('sha256').update(data).digest('hex')
const dir = process.argv[2] || 'generation/build'
const text = name => readFileSync(join(dir,name+'.json'),'utf8')
const load = name => JSON.parse(text(name))
const origin = load('origin')
const catalog = load('catalog')
assert.deepEqual(discover(),catalog,'The live local fixture has changed')
assert.equal(origin.catalog_sha256,sha256(text('catalog')))
assert.equal(origin.fixture_sha256,sha256(readFileSync(new URL('../acceptance/server.mjs',import.meta.url))))
assert.equal(origin.response_sha256,sha256(text('response')))
assert.equal(origin.prompt_sha256,sha256(prompt(catalog,origin.count)))
if (origin.provider==='deterministic-fixture') assert.equal(origin.model,null)
else assert(origin.model && origin.auth==='ChatGPT')
assert(Date.parse(origin.finished)>=Date.parse(origin.started))
const cases = load('cases')
if (!process.argv.includes('--edited')) assert.deepEqual(cases,materialize(load('response')))
assert(cases.length>=20)
assert.equal(cases.length,origin.count)
const tools = new Map(catalog.tools.map(tool=>[tool.name, tool]))
const seen = new Set(), calls = [], categories = new Set()
function unique(key) {
  assert(!seen.has(key),'Duplicate: '+key)
  seen.add(key)
}
const norm = s => s.normalize('NFKC').toLowerCase().replace(/[\p{P}\s]+/gu,'')
for(const test of cases) {
  const {expected_tools:names, expected_arguments:args, case_id:id} = test
  assert.match(id,/^TC-\d{4}$/)
  unique(id)
  assert(norm(test.user_prompt) && norm(test.title))
  unique('prompt:'+norm(test.user_prompt))
  unique('title:'+norm(test.title))
  assert.equal(test.expected_source,'generated')
  assert.equal(test.requires_review,true)
  assert.equal(test.risk_level,'read_only')
  assert(['high','medium','low'].includes(test.priority))
  assert(['basic','variation','tool_selection','arguments','boundary','multi_tool'].includes(test.category))
  categories.add(test.category)
  assert(test.assertions.length && test.assertions.every(a=>a.kind==='review' && a.description.trim()))
  assert.equal(names.length,args.length)
  assert.deepEqual([...new Set(names)],test.allowed_tools)
  assert.deepEqual(test.forbidden_tools,[])
  assert(names.length>=1 && names.length<=4 && names.length===test.max_tool_calls)
  assert.equal(test.timeout_seconds,15)
  unique('steps:'+JSON.stringify(names.map((name,i)=>[name,args[i]])))
  for(const [i,name] of names.entries()) {
    const tool = tools.get(name)
    assert(tool?.annotations.readOnlyHint && !tool.annotations.destructiveHint)
    const {required,properties} = tool.inputSchema
    assert(args[i] && typeof args[i]==='object' && !Array.isArray(args[i]))
    assert.deepEqual(Object.keys(args[i]).sort(), [...required].sort())
    for(const k of required) {
      const field=properties[k], value=args[i][k]
      if(field.type==='integer') assert(Number.isInteger(value) && value>=field.minimum && value<=field.maximum)
      else assert(typeof value==='string' && value.length>=(field.minLength||0) && (!field.enum || field.enum.includes(value)))
    }
    calls.push({jsonrpc:'2.0',id:calls.length+2,method:'tools/call',params:{name,arguments:args[i]}})
  }
}
const used = new Set(calls.map(c=>c.params.name))
assert.equal(used.size,tools.size)
const [, ...results] = server([...init,...calls])
assert.equal(results.length,calls.length)
for(const [i,{id,result,error}] of results.entries()) {
  assert.equal(id,calls[i].id)
  assert(!error && !result?.isError)
  const required=tools.get(calls[i].params.name).outputSchema.required
  assert(required.every(k=>Object.hasOwn(result.structuredContent,k)))
}
console.log(JSON.stringify({cases:cases.length,categories:[...categories],tools:used.size,
  uniquePlans:cases.length,calls:results.length,multiTool:cases.filter(c=>new Set(c.expected_tools).size>1).length,
  model:origin.model,reviewChecks:cases.length},null,2))
