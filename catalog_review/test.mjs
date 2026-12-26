import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {review} from './review.mjs'
import {markdown} from './render.mjs'
import {inspect} from '../engine/inspect.mjs'

const here=fileURLToPath(new URL('.',import.meta.url))
const read=path=>readFileSync(join(here,path),'utf8')
const demo=JSON.parse(read('demo.json'))
const snapshot=(...tools)=>({format:'mcp-inspect/1',ok:true,tools})
const object=(properties={},required=[])=>({type:'object',properties,required})
const tool=(name,description,inputs={},outputs={})=>({name,description,inputSchema:object(inputs),outputSchema:object(outputs)})
const find=(r,rule)=>r.findings.filter(x=>x.rule===rule)
const run=(...args)=>spawnSync(process.execPath,['cli.mjs',...args],{cwd:here,encoding:'utf8'})

test('bilingual synthetic example is reproducible',()=>{
  const r=review(demo)
  assert.deepEqual(JSON.parse(read('example/review.json')),r)
  assert.equal(read('example/review.md'),markdown(r))
  assert.equal(read('example/review.en.md'),markdown(r,'en'))
  assert.equal(r.stats.constraints,2)
  assert.equal(r.stats.comparedPairs,3)
  assert.equal(find(r,'DUPLICATE_DESCRIPTION')[0].similarity,100)
  assert.equal(find(r,'SIMILAR_BUT_DIFFERENT_EFFECTS').length,1)
  assert.equal(find(r,'NAME_OVERLAP').length,1)
  for(const name of ['TIME_FORMAT','NO_OUTPUT_SCHEMA','UNIT_UNCLEAR','MISSING_OUTPUT_UNIT','MISSING_OUTPUT_TIME','MISSING_OUTPUT_SOURCE','UNBOUNDED_LIST'])assert.ok(find(r,name).length,name)
  assert.deepEqual(r.dependencies,[{from:'T01',output:'O02',to:'T02',input:'I01',basis:'NAMED_SOURCE'}])
})

test('English and Chinese overlap without identical wording',()=>{
  const r=review(snapshot(
    tool('get_data','Returns synthetic product durations for selected markets by date'),
    tool('fetch_data_new','Retrieves synthetic product durations for selected markets by date'),
    tool('query_data_v2','查询指定商品的历史耗时格，返回耗时和日期。'),
    tool('search_data','查询指定商品的历史耗时格，返回耗时和日期及来源。')
  ))
  assert.equal(find(r,'NAME_OVERLAP').length,6)
  assert.equal(find(r,'DESCRIPTION_OVERLAP').length,2)
  assert.equal(find(r,'DUPLICATE_DESCRIPTION').length,0)
})

test('default types, ranges and nested aliases, including falsy values',()=>{
  const r=review(snapshot(tool('lookup','', {
    opts:object({
      enabled:{type:'boolean',default:false}, offset:{type:'integer',minimum:0,default:0},
      date:{type:'string',format:'date'},update:{type:'boolean'},weight:{type:'number',description:'单位 kg'},
      amount:{type:'number',description:'in USD',exclusiveMinimum:0,default:0},
      status:{type:'string',enum:['active'],default:'inactive'},a:{type:['null','boolean'],default:null},
      b:{type:'integer',default:1.2},c:{type:'array',minItems:2,maxItems:1},d:{type:'string',default:'🐟',maxLength:1}
    },['enabled'])
  },{duration:{type:'number',description:'单位元'},source:{type:'string'},asOf:{type:'string'}})))
  assert.deepEqual(find(r,'DEFAULT_CONFLICT').map(x=>x.field),['I07','I08','I10'])
  assert.equal(find(r,'EMPTY_RANGE')[0].field,'I11')
  assert.equal(find(r,'REQUIRED_DEFAULT')[0].field,'I02')
  for(const rule of ['UNIT_UNCLEAR','TIME_FORMAT','MISSING_OUTPUT_SOURCE','MISSING_OUTPUT_UNIT','MISSING_OUTPUT_TIME'])assert.equal(find(r,rule).length,0,rule)
})

test('ambiguous identifiers and incompatible types do not infer chains',()=>{
  const s={type:'string'}
  const a=tool('search_orders','',{},{id:s,orderId:s,valid:s,market_code:s})
  const b=tool('get_details','',{id:s,order_id:s,valid:s,market_code:{type:'integer'}})
  b.inputSchema.required=Object.keys(b.inputSchema.properties)
  assert.deepEqual(review(snapshot(a,b)).dependencies,[{from:'T01',to:'T02',output:'O02',input:'I02',basis:'FIELD_MATCH'}])
  assert.deepEqual(review(snapshot(a,b,tool('list_orders','',{},{order_id:s}))).dependencies,[])
})

test('context sizes use compact UTF-8 JSON excluding inspect metadata, long and redundant schemas',()=>{
  const a=tool('update_record','中文🪐'.repeat(512),{
    status:{type:'string',enum:Array.from({length:64},(_,i)=>String(i).repeat(200))},
    page_size:{type:'integer'},limit:{type:'integer'}
  })
  a.annotations={readOnlyHint:true}
  const r=review(snapshot({...a,discoveredAt:'2026',definitionHash:'hash'}))
  const bytes=Buffer.byteLength(JSON.stringify([a]))
  assert.equal(r.stats.definitionBytes,bytes)
  assert.equal(r.stats.tokenScenarios.fourBytes,Math.ceil(bytes/4))
  assert.equal(r.stats.descriptionChars,1536)
  for(const name of ['READ_WRITE_CONFLICT','LARGE_SCHEMA','LONG_DESCRIPTION','LARGE_ENUM','SIMILAR_INPUTS'])assert.equal(find(r,name).length,1,name)
  assert.equal(review(snapshot()).stats.definitionBytes,2)
})

test('no original names, descriptions, defaults, URLs or schema contents in either format',()=>{
  const t=tool('secretNAME','https://private.invalid/secretURL Bearer secretTOKEN',{secretPARAM:{type:'string',description:'secretHELP',default:'secretVALUE',enum:['secretENUM']}},{secretOUTPUT:{type:'string'}})
  t._meta={url:'secretMETA'}
  const r=review({...snapshot(t),address:'secretADDRESS'})
  for(const body of [JSON.stringify(r),markdown(r,'en'),markdown(r)])assert.doesNotMatch(body,/secret|private\.invalid|Bearer/i)
})

test('invalid input, partial snapshots, duplicate names and limits',()=>{
  const t=tool('abc','')
  for(const v of [{},{...demo,ok:false},snapshot(t,t),snapshot(null),snapshot(...Array(301).fill(t))])assert.throws(()=>review(v))
  let nested={}
  for(let i=0;i<33;i++)nested=object({item:nested})
  assert.throws(()=>review(snapshot(tool('deep','',{a:nested}))),/SCHEMA_DEPTH/)
})

test('CLI exports into new directory only, suppresses private filename and parse errors',t=>{
  const base=mkdtempSync(join(here,'.test-'))
  t.after(()=>rmSync(base,{recursive:true,force:true}))
  const out=join(base,'report'),input=join(base,'secretPATH.json')
  writeFileSync(input,JSON.stringify(demo))
  const result=run(input,'--out',out,'--json','--lang','en')
  assert.equal(result.status,0)
  assert.equal(result.stdout,readFileSync(join(out,'review.json'),'utf8'))
  assert.equal(readFileSync(join(out,'review.md'),'utf8'),markdown(review(demo),'en'))
  assert.equal(run(input,'--out',out).status,2)
  writeFileSync(input,'{"secretTOKEN":}')
  const bad=run(input)
  assert.equal(bad.status,2)
  assert.doesNotMatch(bad.stderr,/secret/i)
  assert.equal(run('--demo','--lang','fr').status,2)
})

test('real inspect over local stdio, synthetic build service, normal and faulty versions',async()=>{
  for(const faulty of [false,true]) {
    const command=[process.execPath,join(here,'../acceptance/server.mjs'),...(faulty?['--faulty']:[])]
    const s=await inspect({command})
    assert.equal(s.ok,true)
    const r=review(s)
    assert.equal(r.stats.tools,8)
    assert.equal(r.stats.comparedPairs,28)
    assert.equal(r.stats.constraints,0)
    assert.deepEqual(r.dependencies,[{from:'T05',output:'O04',to:'T06',input:'I01',basis:'NAMED_SOURCE'}])
    assert.deepEqual(find(r,'SHORT_DESCRIPTION').map(x=>x.tool),faulty?['T06']:[])
  }
})
