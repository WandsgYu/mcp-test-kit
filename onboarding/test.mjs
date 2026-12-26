import assert from 'node:assert/strict'
import { test } from 'node:test'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pack, restore, report, validate } from './catalog.mjs'

const home = fileURLToPath(new URL('.',import.meta.url))
const command = join(home,'cli.mjs')
function run(args,input='') {
  const child=spawnSync(process.execPath,args,{input,encoding:'utf8',timeout:10000,env:{},cwd:home})
  assert.equal(child.status,0,child.stderr)
  return child.stdout
}
const hidden='INTERNAL_DO_NOT_EXPORT'
const sample={format:'mcp-inspect/1',ok:true,protocol:'2025-11-25',capabilities:{tools:{}},
  server:{name:hidden},resources:[{uri:'https://private.example'}],instructions:hidden,
  tools:[{name:'secret.tool',description:hidden,annotations:{title:hidden},
    inputSchema:{type:'object',properties:{
      customer_id:{type:'integer',minimum:1,default:123456},
      reason:{type:'string',enum:[hidden,'https://hidden.example/secret'],examples:[hidden],pattern:hidden},
      linked:{$ref:'#/$defs/private_account'},
      payload:{type:'array',items:{type:'object',properties:{balance:{type:'number',description:hidden}}}},
      external:{$ref:'https://hidden.example/schema'},
    },$defs:{private_account:{type:'string',maxLength:9}},required:['customer_id']},
    outputSchema:{type:'object',properties:{private_name:{type:'string',const:hidden}}}
  }]}

test('only known aliases, structural constraints and change records leave the device',()=>{
  const candidate=structuredClone(sample)
  candidate.tools[0].inputSchema.properties.customer_id.minimum=2
  candidate.tools[0].inputSchema.required.push('reason')
  const {share,local}=pack(sample,candidate)
  const encoded=JSON.stringify(share)
  assert.doesNotMatch(encoded,/INTERNAL|private|https|schema\.example|customer_id|secret|balance|description|default|examples|123456|pattern|annotations|private_account/)
  assert.ok(share.counts.breaking>=2)
  assert.equal(share.before.omittedConstraints,2)
  const tool=share.after.tools[0]
  assert.equal(tool.inputSchema.properties[tool.inputSchema.required[0]].minimum,2)
  assert.match(encoded,/#\/\$defs\/d_000001/)
  assert.equal(share.after.tools[0].outputSchema.properties[Object.keys(tool.outputSchema.properties)[0]].const,'v_000001')
  const mapped=restore(local,report(share))
  assert.match(mapped,/secret\.tool/)
  assert.match(mapped,/customer_id/)
  assert.match(mapped,/reason/)
  assert.throws(()=>restore({...local,bundle:'bad'},report(share)))
  assert.deepEqual(pack(sample,candidate).share,share)
  assert.doesNotMatch(JSON.stringify(local),/INTERNAL|https/)
})

test('rejects incomplete snapshots, duplicate tools and untrusted bundles',()=>{
  assert.throws(()=>pack({...sample,ok:false},sample))
  assert.throws(()=>pack({...sample,tools:[...sample.tools,...sample.tools]},sample))
  const {share}=pack(sample,sample)
  const bad=structuredClone(share)
  bad.after.tools[0].inputSchema.description='oops'
  assert.throws(()=>validate(bad))
  share.changes.push({field:'fake'})
  assert.throws(()=>validate(share))
})

test('previous local map keeps aliases stable across releases',()=>{
  const old=pack(sample,sample)
  const next=structuredClone(sample)
  next.tools.unshift({...next.tools[0],name:'aa_first'})
  const {share}=pack(next,next,old.local)
  assert.deepEqual(share.after.tools[0],old.share.after.tools[0])
})

test('pack, report, restore and paginated stdio discovery with no execution',t=>{
  const dir=mkdtempSync(join(home,'check.'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file=s=>join(dir,s)
  const large=structuredClone(sample)
  large.tools=Array.from({length:40},(_,i)=>({...large.tools[0],name:'market_'+i}))
  writeFileSync(file('base.json'),JSON.stringify(sample))
  writeFileSync(file('next.json'),JSON.stringify(large))
  run([command,'pack',file('base.json'),file('next.json'),file('kit')])
  const catalog=file('kit/share/catalog.json')
  const names=file('kit/private/names.json')
  if(process.platform!=='win32') assert.equal(statSync(names).mode & 0o777,0o600)
  run([command,'report',catalog,file('changes.md')])
  run([command,'restore',names,file('changes.md'),file('restored.md')])
  assert.match(readFileSync(file('restored.md'),'utf8'),/market_39/)
  const messages=[['initialize'],['tools/list'],['tools/list',{cursor:'32'}],['tools/call',{name:'t_000001'}]]
  const input=messages.map(([method,params],id)=>JSON.stringify({jsonrpc:'2.0',method,id,params})).join('\n')+'\n'
  const output=run([command,'replay',catalog,'after'],input).trim().split('\n').map(JSON.parse)
  assert.equal(output[1].result.tools.length,32)
  assert.equal(output[2].result.tools.length,8)
  assert.equal(output[3].result.isError,true)
})

test('actual inspect snapshots of the demo, then inspect the synthetic stdio replay',t=>{
  const dir=mkdtempSync(join(home,'check.'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file=s=>join(dir,s)
  const inspect=(name,...cmd)=>run(['../engine/cli.mjs','inspect','--out',file(name),'--',process.execPath,...cmd])
  inspect('left','../acceptance/server.mjs')
  inspect('right','../acceptance/server.mjs','--faulty')
  run([command,'pack',file('left.json'),file('right.json'),file('kit')])
  const bundle=file('kit/share/catalog.json')
  const data=JSON.parse(readFileSync(bundle))
  assert.equal(data.changes.length,0)
  for(const revision of ['before','after']) {
    inspect(revision,command,'replay',bundle,revision)
    const output=JSON.parse(readFileSync(file(revision+'.json')))
    assert.equal(output.tools.length,8)
    assert.equal(output.ok,true)
    assert.match(output.server.name,/offline-schema-replay-/)
    assert.doesNotMatch(JSON.stringify(output),/get_duration|search_indicator|构建现货/)
  }
})
