import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {review,reviewCases,markdown,advice} from './review.mjs'
import {draft,select} from '../design/drafts.mjs'
import {compile} from '../design/compile.mjs'
import {evaluate,validate} from '../universal/plan.mjs'

const read=path=>readFileSync(new URL(path,import.meta.url),'utf8')
const file=path=>JSON.parse(read(path))
const copper=file('../monitor/example/plan.json')
const service='lookup_inventory'
function plan(...cases) {
  return {...structuredClone(copper),allowedTools:[service],cases:cases.map((c,i)=>({tool:service,id:'case-'+i,args:{},
    ...(Array.isArray(c)?{expect:c}:c)}))}
}
const codes=p=>review(p).findings.map(x=>x.code)
const rule=(path,options)=>({path,...options})
const one=(...rules)=>plan(rules)
const root=options=>rule('$',options)
const facts=p=>review(p).findings.filter(x=>x.kind==='PROVEN')

test('three real repository fixtures use the v2 plan semantics',()=>{
  for(const [path,cases,n] of [['../monitor/example/plan.json',3,3],['../repair_lab/evidence/plan.json',9,17],
    ['../repair_lab/evidence/holdout-plan.json',20,25]]) {
    const p=file(path)
    assert.equal(validate(p).length,64)
    const result=review(p)
    assert.equal(result.summary.cases,cases)
    assert.equal(result.summary.assertions,n)
    assert.equal(result.summary.proven,0)
  }
  assert.ok(codes(copper).includes('LENGTH_ONLY'))
  assert.ok(codes(copper).includes('CONTEXT_ONLY'))
})

test('incompatible rules within one call versus compatible refinements',()=>{
  for(const r of [
    {type:'array',contains:'value'},{type:'integer',min:0.1,max:0.8},{equals:'cup',contains:'box'},
    {type:'object',length:2},{length:0,equals:[1]},{equals:null,min:0},{type:'number',equals:false},
    {min:5,max:4},{type:'integer',equals:2.25}
  ])assert.ok(codes(one(root(r))).includes('IMPOSSIBLE_RULE'))
  for(const [a,b] of [[{type:'number'},{type:'integer'}],[{min:1},{max:1}],
    [{equals:0},{type:'integer'}],[{contains:'abc'},{contains:'def'}],
    [{length:2},{type:'array'}],[{equals:false},{type:'boolean'}]]) {
    assert.deepEqual(facts(one(root(a),root(b))),[])
  }
  assert.ok(codes(one(root({min:0.5}),root({max:0.8}),root({type:'integer'}))).includes('GROUP_CONFLICT'))
})

test('ancestor field equality, wildcard nonemptiness and indexed array rules',()=>{
  const clash=[
    [root({equals:{units:2}}),rule('units',{equals:3})],
    [root({equals:{}}),rule('value',{type:'number'})],
    [rule('items',{length:0}),rule('items.*.value',{type:'number'})],
    [rule('items',{length:3}),rule('items.3',{type:'string'})],
    [rule('items',{length:3}),rule('items.length',{equals:4})],
    [rule('items',{type:'object'}),rule('items.*',{type:'string'})],
    [rule('items.*.unit',{equals:'t'}),rule('items.0.unit',{equals:'kg'})],
    [rule('items',{equals:[1,2]}),rule('items.*',{max:1})],
    [rule('items',{type:'array'}),rule('items.title',{type:'string'})]
  ]
  for(const [a,b] of clash) {
    assert.ok(codes(one(a,b)).includes('CONFLICT'),a.path+' '+b.path)
    assert.ok(codes(one(b,a)).includes('CONFLICT'))
  }
  const sample={items:[{unit:'kg'},{unit:'kg'}]}
  const valid=[root({equals:sample}),rule('items',{length:2}),rule('items.*.unit',{equals:'kg'}),
    rule('items.0.unit',{type:'string'}),rule('items.length',{equals:2})]
  assert.ok(valid.every((r,i)=>evaluate(sample,r,i).ok))
  assert.deepEqual(facts(one(...valid)),[])
})

test('cross-check over concrete witnesses accepted by the real universal evaluator',()=>{
  const data=[0,1,-1,2.5,'a','abc',true,false,null,[],[1,2],['abc'],{a:0},{items:[{x:1},{x:2}]},{items:[]},{a:{0:'abc'}}]
  const paths=['$','*','length','a','a.0','0','items','items.*','items.length','items.0.x','items.*.x']
  const predicates=[{type:'integer'},{type:'number'},{type:'object'},{type:'boolean'},{type:'string'},{type:'array'},{type:'null'},
    {length:2},{length:0},{contains:'a'},{min:0},{max:2},{equals:0},{equals:null},{equals:'abc'},{equals:[]}]
  let comparisons=0
  for(const value of data) {
    const rules=[root({equals:value}),...paths.flatMap(p=>predicates.map(x=>rule(p,x)))].filter((r,i)=>evaluate(value,r,i).ok)
    for(const [i,a] of rules.entries())for(const b of rules.slice(i+1)) {
      assert.ok(!facts(one(a,b)).some(x=>x.code!=='DUPLICATE_RULE'))
      comparisons++
    }
  }
  assert.ok(comparisons>100)
})

test('same-sample conflict is advisory; duplicates ignore object key and rule order, preserve array order',()=>{
  const r=review(plan(
    {args:{a:1,b:2},expect:[root({equals:{x:2,y:1}}),rule('x',{equals:2})]},
    {args:{b:2,a:1},expect:[rule('x',{equals:2}),root({equals:{y:1,x:2}})]},
    {args:{b:2,a:1},expect:[rule('x',{equals:3})]},
    {args:{b:2,a:1},toolError:true},
    {args:{b:2,a:1},rpcError:-32602},
    {args:{b:2,a:1},expect:[rule('y',{equals:1})]},
    {args:{a:[1,2]},expect:[root({equals:4})]},
    {args:{a:[2,1]},expect:[root({equals:5})]}
  ))
  assert.equal(r.summary.proven,1)
  assert.deepEqual(r.findings.find(f=>f.code==='DUPLICATE_CASE'),{kind:'PROVEN',code:'DUPLICATE_CASE',case:2,otherCase:1})
  assert.equal(r.findings.find(f=>f.code==='SAMPLE_CONFLICT').kind,'ADVISORY')
  assert.ok(!r.findings.some(f=>f.code==='SAMPLE_CONFLICT'&&f.case>=7))
  const repeat=codes(plan([root({type:'integer'})],[root({min:1})]))
  assert.ok(repeat.includes('REPEATED_CALL'))
  assert.ok(codes(one(root({equals:1}),root({equals:1}))).includes('DUPLICATE_RULE'))
})

test('weak checks and conditional coverage, including true empty cases and RPC errors',()=>{
  for(const [r,code] of [[{type:'string'},'TYPE_ONLY'],[{length:1},'LENGTH_ONLY'],[{contains:'ok'},'SUBSTRING_ONLY'],[{max:10},'ONE_SIDED']])
    assert.ok(codes(one(root(r))).includes(code))
  for(const r of [{length:0},{type:'null'},{min:0,max:1},{equals:false}])
    assert.ok(!codes(one(root(r))).some(x=>x.endsWith('_ONLY')||x==='ONE_SIDED'))
  const normal={args:{query:'copper',filter:{limit:1}},expect:[rule('items.*.code',{type:'string'})]}
  const expected=['CHECK_EMPTY_LIST','CHECK_BOUNDARY','CHECK_EMPTY_INPUT','NO_NEGATIVE']
  const single=codes(plan(normal))
  assert.ok(expected.every(x=>single.includes(x)))
  const full=plan(normal,{args:{query:'',filter:{limit:10}},expect:[root({equals:{items:[]}})]},{args:{query:'negative'},rpcError:-32602})
  validate(full)
  assert.ok(expected.every(x=>!codes(full).includes(x)))
  assert.ok(codes(plan({toolError:true})).includes('NO_SUCCESS'))
})

test('no input content, opaque IDs or payload values appear in the compact report or advice',()=>{
  const p=plan([{path:'PRIVATE_PATH',equals:'PRIVATE_VALUE'},{path:'PRIVATE_PATH',equals:'OTHER_PRIVATE'}])
  p.endpoint='https://private.example/mcp'
  p.allowedTools=p.allowedTools.map(()=>p.cases[0].tool='PRIVATE_TOOL')
  p.cases[0].args={PRIVATE_FIELD:'PRIVATE_DATA'}
  p.cases[0].id='PRIVATE_ID'
  const copy=structuredClone(p)
  const r=review(p)
  assert.deepEqual(p,copy)
  for(const body of [JSON.stringify(r),markdown(r),markdown(r,'en')])assert.doesNotMatch(body,/PRIVATE|https:|2025-11-25/i)
  assert.throws(()=>advice('constructor'))
  assert.throws(()=>advice('PRIVATE'))
  r.findings[0].case='PRIVATE'
  assert.throws(()=>markdown(r))
})

test('invalid grammar and resource limits fail with fixed codes',()=>{
  for(const edit of [x=>x.version=1,x=>x.cases[0].expect[0].path='.',x=>x.authorizeReadOnly=false,
    x=>x.cases[0].expect[0].contains='',x=>x.cases.push(x.cases[0]),x=>x.cases[0].rpcError=1,x=>x.binding.protocol='unknown']) {
    const p=one(root({type:'integer'}));edit(p)
    assert.throws(()=>review(p),{code:'INVALID_PLAN'})
  }
  let v={}
  for(let i=0;i<60;i++)v={child:v}
  assert.throws(()=>review(one(root({equals:v}))),{code:'LIMIT'})
})

test('browser-native import with all I/O disabled and report position checks',async()=>{
  const body=read('./review.mjs')
  const browser=await import('data:text/javascript;base64,'+Buffer.from(body).toString('base64'))
  const fetch=globalThis.fetch
  globalThis.fetch=()=>{throw Error('network')}
  try {
    const output=browser.review(copper)
    assert.deepEqual(output,review(copper))
    assert.match(browser.markdown(output,'en'),/C3/)
    assert.match(browser.markdown(output),/验收计划/)
  }finally{globalThis.fetch=fetch}
})

test('CLI returns 0 for suggestions, 1 for contradictions, 2 for malformed input',()=>{
  const run=(...args)=>spawnSync(process.execPath,['cli.mjs',...args],{cwd:import.meta.dirname,encoding:'utf8'})
  const normal=run('../monitor/example/plan.json','--json')
  assert.equal(normal.status,0)
  assert.deepEqual(JSON.parse(normal.stdout),review(copper))
  const bad=run('PRIVATE_FILENAME.json')
  assert.equal(bad.status,2)
  assert.doesNotMatch(bad.stderr,/PRIVATE_FILENAME/)
  const conflict=run('sample.json','--lang','en')
  assert.equal(conflict.status,1)
  assert.match(conflict.stdout,/CONFLICT/)
})

test('design compile passes a real snapshot through the quality checker without modifying it',()=>{
  const snapshot=file('../selection/example/snapshot.json')
  const document=draft(snapshot)
  const chosen=document.cases.find(x=>x.tool==='get_indicator_history'&&x.focus==='array_cardinality')
  const selection=select(document,[chosen.id])
  Object.assign(selection,{authorizeReadOnly:true,allowedTools:[chosen.tool],endpoint:'https://fixture.invalid/mcp'})
  Object.assign(selection.selected[0],{args:{days:3},expectedSource:'Synthetic regression fixture',expect:[{path:'prices',length:3}]})
  const {plan,manifest}=compile(snapshot,document,selection)
  assert.ok(codes(plan).includes('LENGTH_ONLY'))
  assert.equal(validate(plan),manifest.planHash)
})

test('stored synthetic reports match both renderers and preserve actual conflict count',()=>{
  const p=file('./sample.json')
  validate(p)
  const r=review(p)
  assert.deepEqual(r,file('./sample.report.json'))
  assert.equal(read('./sample.en.md'),markdown(r,'en'))
  assert.equal(read('./sample.zh.md'),markdown(r))
  assert.equal(r.findings.filter(x=>x.code==='CONFLICT').length,1)
  assert.equal(r.findings.filter(x=>x.code==='SAMPLE_CONFLICT').length,1)
})

test('draft review needs only cases and cannot create an authorization',()=>{
  const draft=structuredClone(copper.cases)
  const result=reviewCases(draft)
  assert.deepEqual(result,review(copper))
  assert.deepEqual(draft,copper.cases)
  for(const invalid of [[],null,[{}],[{...draft[0],tool:'delete_it'}]])assert.throws(()=>reviewCases(invalid))
})
