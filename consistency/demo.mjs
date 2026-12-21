import {spawnSync} from 'node:child_process'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {checkConsistency} from './check.mjs'
import assert from 'node:assert/strict'

const fixture=fileURLToPath(new URL('../matrix/fixture.mjs',import.meta.url))
const variants=new Map([['normal',[]],['text-drift',['--text-drift']],['structured-drift',['--structured-drift']],['faulty-both',['--faulty']]])
export function inventory(variant) {
  assert.ok(variants.has(variant))
  const messages=[
    {id:1,method:'initialize',params:{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'consistency-demo',version:'1'}}},
    {method:'notifications/initialized'},
    {id:2,method:'tools/list',params:{}},
    {id:3,method:'tools/call',params:{name:'get_inventory',arguments:{}}}
  ]
  const input=messages.map(m=>JSON.stringify({jsonrpc:'2.0',...m})).join('\n')+'\n'
  const proc=spawnSync(process.execPath,[fixture,...variants.get(variant)],{input,encoding:'utf8',env:{},timeout:5000})
  assert.equal(proc.status,0)
  const [init,tools,raw]=proc.stdout.trim().split('\n')
  assert.equal(JSON.parse(init).result.serverInfo.name,'copper-demo')
  assert.ok(JSON.parse(tools).result.tools.some(t=>t.name==='get_inventory'&&t.annotations.readOnlyHint))
  assert.equal(JSON.parse(raw).id,3)
  return raw
}
export function demo() {
  const runs=[]
  for(const [variant] of variants) {
    const report=checkConsistency(inventory(variant))
    assert.equal(report.gate,variant.endsWith('-drift')?'FAIL':'PASS')
    runs.push({origin:'matrix/fixture.mjs',variant,report})
  }
  // Deliberate postprocessing is confined to these additional examples.
  const rpc=JSON.parse(inventory('normal'))
  const t=JSON.parse(rpc.result.content[0].text)
  t.value++
  t.unit='kg'
  rpc.result.content[0].text=JSON.stringify(t)
  const report=checkConsistency(JSON.stringify(rpc))
  assert.deepEqual(report.issues.map(x=>x.code),['UNIT','NUMBER'])
  runs.push({origin:'edited-local-copy',variant:'different-value-and-unit',report})
  return runs
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)console.log(JSON.stringify(demo(),null,2))
