import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { checkChannels } from './check.mjs'

const block=text=>({type:'text',text})
const compare=(a,b)=>checkChannels({content:[block(JSON.stringify(a))],structuredContent:b})
const cli=input=>spawnSync(process.execPath,['cli.mjs'],{cwd:new URL('./',import.meta.url),input,encoding:'utf8'})
test('all 48 recorded synthetic responses separate non-JSON prose from comparable JSON',async()=>{
  const lines=(await readFile(new URL('../compatibility/results.jsonl',import.meta.url),'utf8')).trim().split('\n')
  const counts={MATCH:0,INCONCLUSIVE:0}
  let errors=0
  for (const line of lines) {
    const row=JSON.parse(line)
    for (const {sent} of row.cases) {
      const r=checkChannels(sent)
      counts[r.status]++
      if(r.isError) errors++
      assert.equal(r.isError,sent.isError)
      assert.equal(r.status,row.variant==='split'?'INCONCLUSIVE':'MATCH')
      if (row.variant==='split') {
        assert.equal(r.text,'FREE_TEXT')
        assert.deepEqual(r.fields,[{path:'$.code',text:null,structured:true,issue:'UNKNOWN'}])
      }
      assert.doesNotMatch(JSON.stringify(r),/INVENTORY|RETURNS|库存为|LIMIT_TOO_LOW|仓库不存在|UNKNOWN_REGION/)
    }
  }
  assert.deepEqual(counts,{MATCH:24,INCONCLUSIVE:24})
  assert.equal(errors,24)
})
test('nested arrays, Unicode, missing vs null and distinct conflict types',()=>{
  const r=compare({仓库:[{名:'甲',价格:1,备注:null},{名:'乙'}],空:{}},{仓库:[{名:'丙',价格:'1',额外:0}],空:{}})
  assert.equal(r.status,'DIFFERENT')
  const issues=Object.fromEntries(r.fields.map(x=>[x.path,x.issue]))
  assert.equal(issues['$.仓库'],'ARRAY_LENGTH')
  assert.equal(issues['$.仓库[0].名'],'VALUE_CONFLICT')
  assert.equal(issues['$.仓库[0].价格'],'TYPE_CONFLICT')
  assert.equal(issues['$.仓库[0].额外'],'STRUCTURED_ONLY')
  assert.equal(issues['$.仓库[0].备注'],'TEXT_ONLY')
  assert.equal(issues['$.仓库[1].名'],'TEXT_ONLY')
  assert.equal(issues['$.空'],'MATCH')
  assert.doesNotMatch(JSON.stringify(r),/甲|乙|丙/)
})
test('nested key order, escaped text, empty arrays and empty objects',()=>{
  assert.equal(compare({a:[],b:{k:'"\\{}[]'}},{b:{k:'"\\{}[]'},a:[]}).status,'MATCH')
  assert.equal(compare({},{}).status,'MATCH')
  assert.equal(compare({a:{}},{a:{item:1}}).fields[0].path,'$.a.item')
  assert.equal(compare({items:[1,2]},{items:[2,1]}).fields.filter(x=>x.issue==='VALUE_CONFLICT').length,2)
})
test('prose, fences, multiple blocks and non-object JSON stay inconclusive',()=>{
  for (const text of ['unit hidden','前言 {"a":1}','```json\n{"a":1}\n```','1','false','null','[{"a":1}]','', '{"a":1,"\\u0061":2}']) {
    const r=checkChannels({content:[block(text)],structuredContent:{a:1}})
    assert.equal(r.status,'INCONCLUSIVE')
    assert.deepEqual(r.fields,[{path:'$.a',structured:true,text:null,issue:'UNKNOWN'}])
  }
  for (const content of [[],[block('{}'),block('{}')],[{type:'image',data:'secret'}]]) {
    assert.equal(checkChannels({content,structuredContent:{a:1}}).status,'INCONCLUSIVE')
  }
  const single=checkChannels({content:[block('{"a":1}')]})
  assert.equal(single.status,'INCONCLUSIVE')
  assert.deepEqual(single.fields,[{path:'$.a',structured:false,text:true,issue:'UNKNOWN'}])
})
test('tool errors retain error flag while RPC error envelopes and malformed content are rejected',()=>{
  const r=checkChannels({content:[block('{"code":"not-shown"}')],structuredContent:{code:'different-hidden'},isError:true})
  assert.equal(r.status,'DIFFERENT')
  assert.equal(r.isError,true)
  assert.match(r.recommendations.at(-1),/错误/)
  assert.doesNotMatch(JSON.stringify(r),/not-shown|different-hidden/)
  for (const bad of [{error:{message:'not-shown'}},{content:[block(12)]},{content:[],isError:'yes'},{content:[],structuredContent:[]},null,
    '{"content":[],"content":[]}','{secret']) assert.equal(checkChannels(bad).status,'INVALID')
})
test('masks unsafe keys and excludes values, annotations, unrelated blocks, and input diagnostics',()=>{
  const hidden='DO-NOT-DISCLOSE-94826354'
  const data={token:hidden,'a@b.private':hidden,'<script>':1,'+19871234567':'zzz','sk-secretvalue':'ignored','__proto__key':hidden}
  const result={content:[block(JSON.stringify(data)),{type:'image',data:hidden}],structuredContent:data,_meta:{secret:hidden}}
  const r=checkChannels(JSON.stringify(result))
  assert.equal(r.status,'MATCH')
  assert.doesNotMatch(JSON.stringify(r),/DO-NOT|94826354|a@b|private|script|19871234567|secretvalue|ignored|zzz/)
  const invalid=cli('{"content":'+hidden)
  assert.equal(invalid.status,2)
  assert.ok(!(invalid.stdout+invalid.stderr).includes(hidden))
})
test('uncertain numbers and traversal limits never produce a false match',()=>{
  assert.equal(compare({id:Number.MAX_SAFE_INTEGER+1},{id:Number.MAX_SAFE_INTEGER+1}).status,'INCONCLUSIVE')
  let deep={a:1}
  for(let i=0;i<40;i++) deep={a:deep}
  assert.equal(compare(deep,deep).reason,'LIMIT')
  const large={x:Array(3000).fill(0)}
  assert.equal(compare(large,large).reason,'LIMIT')
  assert.equal(checkChannels(' '.repeat(1024*1024+1)).reason,'LIMIT')
})
test('CLI accepts stdin and maps comparison outcomes to distinct exits',()=>{
  for(const [text,expected] of [['{"q":2}',0],['{"q":4}',1],['free text',3]]) {
    const p=cli(JSON.stringify({content:[block(text)],structuredContent:{q:2}}))
    assert.equal(p.status,expected)
    assert.equal(p.stderr,'')
    assert.ok(JSON.parse(p.stdout).status)
  }
})
