import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {checkConsistency as check,markdown,advice} from './check.mjs'
import {demo,inventory} from './demo.mjs'

const text=value=>({type:'text',text:value})
const result=(a,b)=>({content:[text(JSON.stringify(a))],structuredContent:b})
const pair=(a,b)=>JSON.stringify(result(a,b))
const numeric=(a,b)=>'{"content":[{"type":"text","text":'+JSON.stringify('{"value":'+a+'}')+'}],"structuredContent":{"value":'+b+'}}'
const codes=r=>r.issues.map(x=>x.code)
const cli=(raw,...args)=>spawnSync(process.execPath,['cli.mjs','-',...args],{cwd:import.meta.dirname,encoding:'utf8',input:raw})

test('plain result, different key order, arrays, nested Unicode and null',()=>{
  const r=check(pair({中文:[1,null,true],box:{}},{box:{},中文:[1,null,true]}))
  assert.equal(r.gate,'PASS')
  assert.equal(r.status,'MATCH')
  assert.equal(r.numberSource,'RAW')
  assert.equal(r.summary.differences,0)
})
test('complete JSON-RPC reply and private metadata',()=>{
  const raw=JSON.stringify({jsonrpc:'2.0',id:'PRIVATE_ID',result:{...result({v:1},{v:1}),_meta:{notes:'PRIVATE_TEXT'}}})
  assert.equal(check(raw).gate,'PASS')
  assert.doesNotMatch(JSON.stringify(check(raw)),/PRIVATE/)
})
test('legal number values with same type still fail',()=>{
  const r=check(numeric('18.02','18.01'))
  assert.equal(r.gate,'FAIL')
  assert.deepEqual(r.issues,[{path:'$.k1',code:'NUMBER',text:'number',structured:'number',source:'both'}])
})
test('unit and currency labels, including Chinese fields',()=>{
  const r=check(pair({单位:'吨',currencyCode:'USD',unit:'t'},{单位:'克',currencyCode:'CNY',unit:'g'}))
  assert.deepEqual(codes(r),['UNIT','UNIT','UNIT'])
  assert.doesNotMatch(markdown(r),/USD|CNY|吨|克/)
})
test('missing fields versus explicit null',()=>{
  const r=check(pair({a:null,b:0},{b:null,c:false}))
  assert.deepEqual(codes(r),['TEXT_ONLY','TYPE','STRUCTURED_ONLY'])
  assert.deepEqual(r.issues.map(x=>x.source),['text','both','structuredContent'])
  assert.equal(r.issues[0].structured,'absent')
  assert.equal(r.issues[2].text,'absent')
})
test('ordinary string and boolean conflicts',()=>{
  assert.deepEqual(codes(check(pair({a:'A',b:true},{a:'B',b:false}))),['VALUE','VALUE'])
})
test('objects with same keys but shuffled array order',()=>{
  const r=check(pair({rows:[{x:1,y:'a'},{x:2},null]},{rows:[null,{x:2},{y:'a',x:1}]}))
  assert.deepEqual(codes(r),['ARRAY_ORDER'])
  assert.equal(r.issues[0].text,'array')
})
test('array order requires equal multiplicity, not just equal sets',()=>{
  assert.deepEqual(codes(check(pair({a:[1,1,2]},{a:[1,2,2]}))),['NUMBER'])
  assert.deepEqual(codes(check(pair({a:[1,1,2]},{a:[2,1,1]}))),['ARRAY_ORDER'])
})
test('array size and unmatched tail are localized',()=>{
  const r=check(pair({a:[1,2]},{a:[1]}))
  assert.deepEqual(codes(r),['ARRAY_SIZE','TEXT_ONLY'])
  assert.equal(r.issues[1].path,'$.k1[1]')
})
test('nested arrays, escaped names, explicit local JSON pointers',()=>{
  const r=check(pair({'a~/':[{深层:{'':{value:1}}}]},{'a~/':[{深层:{'':{value:2}}}]}),{localPaths:true})
  assert.equal(r.issues[0].pointer,'/a~0~1/0/深层//value')
  assert.equal(r.issues[0].path,'$.k1[0].k1.k1.k1')
  assert.doesNotMatch(markdown(r),/深层|a~0/)
  assert.match(markdown(r,'en',{localPaths:true}),/深层/)
})
test('anonymity includes field names, aliases stable when object key order changes',()=>{
  const r=check(pair({customerEmail:'SECRET_A',Amount:66},{Amount:77,customerEmail:'SECRET_B'}))
  const s=check(pair({Amount:66,customerEmail:'SECRET_A'},{customerEmail:'SECRET_B',Amount:77}))
  assert.deepEqual(r,s)
  assert.doesNotMatch(JSON.stringify(r)+markdown(r)+markdown(r,'en'),/customerEmail|Amount|SECRET_|66|77/)
  assert.throws(()=>markdown(r,'zh',{localPaths:true}))
})
test('local Markdown neutralizes delimiters, line breaks and markup',()=>{
  const key='a|b\n<img src=x>\u0060'
  const r=check(pair({[key]:1},{[key]:2}),{localPaths:true})
  assert.doesNotMatch(markdown(r,'zh',{localPaths:true}),/<img|a\|b/)
  assert.throws(()=>markdown({...r,reason:'private'}))
  assert.throws(()=>advice('constructor'))
  assert.throws(()=>{r.issues[0].path='modified'})
})
test('equivalent decimal and exponent notation, including signed zero',()=>{
  for(const [a,b] of [['1','1.00'],['-0','0.0'],['12.300','123e-1'],['-5.00e+1','-50'],['1E-7','0.00000010']])
    assert.equal(check(numeric(a,b)).gate,'PASS')
})
test('distinct integers mapping to the same JS Number are different',()=>{
  const a='9007199254740992',b='9007199254740993'
  assert.equal(Number(a),Number(b))
  const r=check(numeric(a,b))
  assert.equal(r.gate,'FAIL')
  assert.deepEqual(codes(r),['NUMBER','PRECISION'])
})
test('long fraction hidden by JS round-trip, source retained',()=>{
  const r=check(numeric('0.1','0.100000000000000000000001'))
  assert.equal(r.gate,'FAIL')
  assert.equal(r.issues[1].source,'structuredContent')
  assert.equal(check(numeric('0.100000000000000000000001','0.1')).issues[1].source,'text')
})
test('equivalent unsafe integers and huge exponents have review gate',()=>{
  for(const [a,b] of [['9007199254740992','90071992547409920e-1'],['1e99999','10e99998'],['1e-800','10e-801']]) {
    const r=check(numeric(a,b))
    assert.equal(r.gate,'REVIEW')
    assert.equal(r.status,'MATCH')
    assert.equal(r.reason,'PRECISION')
  }
  assert.equal(check(numeric('1e-800','0')).gate,'FAIL')
})
test('parsed unsafe numbers never claim exact original equality',()=>{
  const r=check(JSON.parse(numeric('9007199254740992','9007199254740993')))
  assert.equal(r.numberSource,'PARSED')
  assert.equal(r.status,'INCONCLUSIVE')
  assert.equal(r.gate,'REVIEW')
  assert.equal(check(result({a:1},{a:NaN})).gate,'INVALID')
})
test('numbers inside strings, object keys, escape sequences and arrays are not tokens',()=>{
  const v={'123':'-12.341E-4',a:'\\"0123',nested:['1e+3',1,'中文']}
  assert.equal(check(pair(v,v)).gate,'PASS')
  assert.deepEqual(codes(check(pair({'1':'15'},{'1':15}))),['TYPE'])
})
test('duplicate keys in RPC and either channel are invalid even when escaped',()=>{
  const rpc='{"jsonrpc":"2.0","id":1,"id":2,"result":'+pair({},{})+'}'
  const duplicate='{"x":1,"\\u0078":2}'
  const raw=JSON.stringify({content:[text(duplicate)],structuredContent:{x:2}})
  for(const input of [rpc,raw,'{"content":[],"structuredContent":'+duplicate+'}'])assert.equal(check(input).reason,'DUPLICATE_KEY')
})
test('prose is not missing fields, extracted snippets are not canonical JSON',()=>{
  for(const t of ['Done','Result: {"x":1}','{"x":1} other']) {
    const r=check({content:[text(t)],structuredContent:{x:1}})
    assert.equal(r.gate,'REVIEW')
    assert.equal(r.reason,'FREE_TEXT')
    assert.deepEqual(r.issues,[])
  }
})
test('multiple text blocks, non-object JSON and absent channels are inconclusive',()=>{
  for(const [x,reason] of [[{content:[]},'ABSENT'],[{content:[text('{}'),text('{}')]},'MULTIPLE'],
    [{content:[text('[]')]},'NON_OBJECT'],[{content:[text('{}')]},'NO_STRUCTURED']]) {
    const r=check(x)
    assert.equal(r.reason,reason)
    assert.equal(r.status,'INCONCLUSIVE')
  }
})
test('tool error cannot yield a passing gate, even with matching channels',()=>{
  const r=check({...result({a:1},{a:1}),isError:true})
  assert.equal(r.gate,'REVIEW')
  assert.equal(r.reason,'TOOL_ERROR')
  assert.equal(check({...result({a:1},{a:2}),isError:true}).gate,'FAIL')
})
test('RPC error is distinguishable from a missing result and never exposes its message',()=>{
  const r=check({jsonrpc:'2.0',id:null,error:{code:-32602,message:'PRIVATE_MESSAGE'}})
  assert.equal(r.reason,'RPC_ERROR')
  assert.doesNotMatch(JSON.stringify(r)+markdown(r),/PRIVATE_MESSAGE|32602/)
})
test('malformed envelopes, RPC request and invalid CallToolResult shapes',()=>{
  for(const input of ['{','[]','null',{id:1,result:result({},{})},{jsonrpc:'2.0',result:result({},{})},
    {jsonrpc:'2.0',id:1,result:result({},{}),error:{}},{jsonrpc:'2.0',id:1,method:'tools/call'},
    {content:[text(42)]},{content:[],structuredContent:[]},{content:[],isError:1}])
      assert.equal(check(input).gate,'INVALID')
})
test('depth and size are bounded, maliciously long exponents do not expand',()=>{
  let v={}
  for(let i=0;i<42;i++)v={nested:v}
  assert.equal(check(pair(v,v)).reason,'LIMIT')
  assert.equal(check('a'.repeat(1024*1024+1)).reason,'LIMIT')
  assert.equal(check(numeric('1e'+'1'.repeat(100),'0')).reason,'LIMIT')
})
test('issue output capped without hiding machine counts',()=>{
  const r=check(pair({a:Array(125).fill(10)},{a:Array(125).fill(20)}))
  assert.equal(r.gate,'FAIL')
  assert.equal(r.issues.length,100)
  assert.equal(r.summary.differences,125)
  assert.equal(r.summary.omitted,25)
})
test('real local stdio matrix fixture, independent text and structured type changes',()=>{
  const a=check(inventory('text-drift')),b=check(inventory('structured-drift'))
  assert.equal(a.issues[0].text,'string')
  assert.equal(a.issues[0].structured,'number')
  assert.equal(b.issues[0].text,'number')
  assert.equal(b.issues[0].structured,'string')
  assert.deepEqual(demo(),JSON.parse(readFileSync(new URL('./evidence.json',import.meta.url))))
})
test('CLI stdin, independent gates, opt-in paths, no filenames on parser errors',()=>{
  assert.equal(cli(pair({},{})).status,0)
  const diff=cli(pair({PRIVATE_FIELD:1},{PRIVATE_FIELD:2}),'--lang','en')
  assert.equal(diff.status,1)
  assert.doesNotMatch(diff.stdout+diff.stderr,/PRIVATE_FIELD/)
  const local=cli(pair({PRIVATE_FIELD:1},{PRIVATE_FIELD:2}),'--local-paths','--json')
  assert.equal(JSON.parse(local.stdout).issues[0].pointer,'/PRIVATE_FIELD')
  assert.equal(cli('[').status,2)
  assert.equal(cli('{"content":[]}').status,3)
  const missing=spawnSync(process.execPath,['cli.mjs','PRIVATE_FILE.json'],{cwd:import.meta.dirname,encoding:'utf8'})
  assert.equal(missing.status,2)
  assert.doesNotMatch(missing.stderr,/PRIVATE_FILE/)
})

test('numeric units counts and compound unit labels have distinct codes',()=>{
  const r=check(pair({priceUnit:'kg',units:10,net_unit:'g'},{priceUnit:'t',units:11,net_unit:'kg'}))
  assert.deepEqual(codes(r),['UNIT','UNIT','NUMBER'])
})
test('fractional RPC error codes cannot be accepted after decimal rounding',()=>{
  const r=check('{"jsonrpc":"2.0","id":2,"error":{"code":-32602.00000000000000001,"message":"x"}}')
  assert.equal(r.gate,'INVALID')
})
test('valid RPC envelope with image and one text block, precise input',()=>{
  const raw='{"jsonrpc":"2.0","id":"inventory","result":'+numeric('12.3400000000000001','12.34').replace('"content":[','"content":[{"type":"image","data":"aA==","mimeType":"image/png"},')+'}'
  const r=check(raw)
  assert.equal(r.status,'DIFFERENT')
  assert.deepEqual(codes(r),['NUMBER','PRECISION'])
})
test('examples and CLI file mode',()=>{
  const raw=readFileSync(new URL('./example.json',import.meta.url),'utf8')
  const r=check(raw)
  assert.equal(r.gate,'FAIL')
  for(const code of ['UNIT','NUMBER','PRECISION','ARRAY_ORDER','STRUCTURED_ONLY'])assert.ok(codes(r).includes(code))
  assert.equal(markdown(r),readFileSync(new URL('./example.zh.md',import.meta.url),'utf8'))
  assert.equal(markdown(r,'en'),readFileSync(new URL('./example.en.md',import.meta.url),'utf8'))
  const local=spawnSync(process.execPath,['cli.mjs','example.json','--json'],{cwd:import.meta.dirname,encoding:'utf8'})
  assert.equal(local.status,1)
  assert.deepEqual(JSON.parse(local.stdout),r)
})
