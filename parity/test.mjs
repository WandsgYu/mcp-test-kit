import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { compare, markdown, ParityError } from './compare.mjs'

const sample=name=>readFileSync(new URL('./example/'+name,import.meta.url),'utf8')
const string=JSON.stringify
const apiMcp={api:'n',mcp:'n'},all={web:'n',...apiMcp}
const map=(paths=apiMcp,extra={})=>string({checks:[{type:'number',paths,...extra}]})
function row(data,extra={}) {
  const paths=Object.fromEntries(Object.keys(data).map(k=>[k,'n']))
  const inputs=Object.fromEntries(Object.entries(data).map(([k,v])=>[k,string({n:v})]))
  return compare(map(paths,extra),inputs).rows[0]
}
const cli=(...args)=>spawnSync(process.execPath,['cli.mjs',...args],{cwd:import.meta.dirname,encoding:'utf8'})

test('three-source demonstration and shareable Markdown',()=>{
  const inputs=Object.fromEntries(['web','api','mcp'].map(k=>[k,sample(k+'.json')]))
  const r=compare(sample('map.json'),inputs)
  assert.equal(r.passed,1)
  assert.deepEqual(r.rows.map(x=>x.status),['MATCH','MCP_DEVIATION','BASELINE_CONFLICT','INCOMPLETE','TIME_GAP'])
  assert.equal(r.rows[1].pairs.at(-1).direction,'LOWER')
  assert.deepEqual(r.rows[3].issues,[{source:'mcp',code:'MISSING'}])
  assert.equal(markdown(r),sample('report.md'))
  assert.match(markdown(r,'en'),/Web\/API conflict/)
  assert.doesNotMatch(string(r)+markdown(r),/72150|860|805|price|CNY|stock|吨|structuredContent|2026-12-20/)
})
test('all source pairs supported and stable regardless of input ordering',()=>{
  for(const data of [{mcp:2,web:1},{mcp:2,api:1},{api:2,web:1}]) {
    assert.equal(row(data).status,'DIFFERENT')
    assert.equal(row(data).pairs[0].direction,'HIGHER')
  }
  assert.equal(row({api:3,mcp:3,web:1}).status,'BASELINE_CONFLICT')
  assert.equal(row({api:1,mcp:3,web:1}).status,'MCP_DEVIATION')
  assert.equal(row({api:1,mcp:2,web:0},{absolute:1}).status,'BORDERLINE')
})
test('decimal arithmetic is exact at tolerance edges and for long integral values',()=>{
  assert.equal(row({api:0.1,mcp:0.4},{absolute:0.3}).status,'MATCH')
  assert.equal(row({api:-100,mcp:-101},{relative:0.01}).status,'MATCH')
  assert.equal(row({api:-100,mcp:-101.001},{relative:0.01}).status,'DIFFERENT')
  assert.equal(row({api:0,mcp:0.01},{relative:1}).status,'DIFFERENT')
  assert.equal(compare(map(),{api:'{"n":9007199254740993}',mcp:'{"n":9007199254740992}'}).passed,0)
  assert.equal(compare(map(),{api:'{"n":1.2e-6}',mcp:'{"n":0.0000012}'}).passed,1)
  assert.throws(()=>compare(map(),{api:'{"n":1e900}',mcp:'{}'}),/NUMBER_LIMIT/)
})
test('explicit unit declarations only, unknown / missing units remain separate',()=>{
  const rule=map(apiMcp,{units:{api:'u',mcp:'u'},factors:{kg:1,g:0.001}})
  const result=compare(rule,{api:'{"n":1,"u":"kg"}',mcp:'{"n":1000,"u":"g"}'})
  assert.equal(result.passed,1)
  assert.equal(result.rows[0].pairs[0].converted,true)
  const missing=compare(rule,{api:'{"n":1}',mcp:'{"n":1,"u":"lb"}'})
  assert.deepEqual(missing.rows[0].issues.map(x=>x.code),['MISSING_UNIT','UNKNOWN_UNIT'])
})
test('timezone equivalence, exact skew limit and invalid timestamps',()=>{
  const at='2024-02-29T00:00:00Z',rule={type:'timestamp',maxSkewMs:5}
  assert.equal(row({api:at,mcp:'2024-02-29T08:00:00.005+08:00'},rule).status,'MATCH')
  assert.equal(row({api:at,mcp:'2024-02-29T00:00:00.006Z'},rule).status,'TIME_GAP')
  for(const invalid of ['2024-02-30T00:00:00Z','2023-02-29T00:00:00Z','2024-02-29','2024-02-29T00:00:00',0]) {
    assert.equal(row({api:at,mcp:invalid},rule).issues[0].code,'INVALID_TIME')
  }
  const data=compare(map(apiMcp,{asOf:{api:'time',mcp:'time'}}),{api:'{"n":1}',mcp:'{"n":2}'})
  assert.equal(data.rows[0].issues[0].code,'MISSING_TIME')
})
test('text and booleans compare strictly, missing, null and wrong types get separate codes',()=>{
  assert.equal(row({api:true,mcp:false},{type:'boolean'}).status,'DIFFERENT')
  assert.equal(row({api:'甲',mcp:'甲 '},{type:'text'}).status,'DIFFERENT')
  assert.deepEqual(row({web:undefined,api:null,mcp:'123'}).issues.map(x=>x.code),['MISSING','NULL_VALUE','TYPE'])
  assert.equal(compare(map({api:'读数.0.数值',mcp:'data'}),{api:'{"读数":[{"数值":10}]}',mcp:'{"data":10}'}).passed,1)
})
test('no evaluation or echo of untrusted field names or values',()=>{
  const privateText='https://invalid.example/path?secret=hidden'
  const result=compare(map({api:'private_code',mcp:'other'},{type:'text'}),{api:string({private_code:privateText}),mcp:'{"other":"<script>bad</script>"}'})
  assert.equal(result.passed,0)
  assert.doesNotMatch(markdown(result)+string(result),/https:|secret|private_code|script|hidden/)
  for(const p of ['__proto__','constructor.x','x.0.toString()','a;alert(1)','x..b','items[0]']) {
    assert.throws(()=>compare(map({api:p,mcp:'x'}),{api:'{}',mcp:'{}'}),ParityError)
  }
})
test('strict JSON rejects malformed, ambiguous, missing and oversized input',()=>{
  for(const invalid of ['{"n":1,"\\u006e":2}','{"n":1,}','[2,]','{"n":NaN}','01','{"a":3}x','[1 2]','"\\x"','['.repeat(44)+']'.repeat(44),' '.repeat(1048577)]) {
    assert.throws(()=>compare(map(),{api:invalid,mcp:'{}'}),ParityError)
  }
  assert.throws(()=>compare(map(),{api:'{}'}),/INVALID_SOURCES/)
  assert.throws(()=>compare(map(),{api:'{}',mcp:'{}',extra:'{}'}),/INVALID_SOURCES/)
})
test('reject ambiguous mappings and invalid tolerances',()=>{
  const input={api:'{}',mcp:'{}'}
  for (const extra of [{absolute:-1},{relative:2},{absolute:'1'},{type:'text',relative:1},{factors:{}},
    {units:apiMcp,factors:{kg:0}},{asOf:{api:'n'}},{maxSkewMs:1},{unsupported:true}]) {
    assert.throws(()=>compare(map(apiMcp,extra),input),/INVALID_MAPPING/)
  }
  assert.throws(()=>compare(map(all),input),/INVALID_MAPPING/)
})
test('CLI exits 0, 1, 2, 3 separately and never prints input paths',t=>{
  const dir=mkdtempSync(join(tmpdir(),'parity-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file=join(dir,'map.json')
  writeFileSync(file,map({web:'stock',api:'inventory'}))
  const args=['--map',file,'--web','example/web.json','--api','example/api.json']
  assert.equal(cli(...args).status,0)
  assert.equal(cli('--demo').status,1)
  assert.equal(JSON.parse(cli('--demo','--json').stdout).total,5)
  const failed=cli('--map','my-private-path')
  assert.equal(failed.status,2)
  assert.doesNotMatch(failed.stderr,/my-private-path/)
  writeFileSync(file,map({web:'x',api:'inventory'}))
  assert.equal(cli(...args).status,3)
})
