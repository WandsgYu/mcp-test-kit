import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {targets,versions} from './policy.mjs'
const rows=readFileSync(new URL('50707930338.jsonl',import.meta.url),'utf8').trim().split('\n').map(s=>JSON.parse(s))
assert.equal(rows.length,15)
for(const os of Object.keys(targets))for(const [client,version] of Object.entries(versions)){
 const row=rows.find(x=>x.os===os&&x.client===client)
 const first=client==='workbuddy'
 assert.ok(Number.isSafeInteger(row.ms)&&row.ms>0&&row.ms<=60500)
 assert.deepEqual(row,{format:'mcp-hosted/1',os,arch:os==='darwin'?'arm64':'x64',client,version,
  complete:true,ok:!first,cleanup:true,ms:row.ms,posts:first?10:13,calls:first?2:3,
  pagesRead:first?1:2,pages:2,verdicts:['PASS','PASS',first?'HIDDEN':'PASS'],stage:null})
}
console.log('15 sessions, 42 passes, 3 hidden, 42 calls, 186 POSTs')
import {aggregate,markdown} from './summary.mjs'
const source=type=>readFileSync(new URL('./archive/acceptance.'+type,import.meta.url),'utf8').replaceAll('\r\n','\n')
const doc=JSON.parse(source('json'))
assert.equal(doc.run,'50709915878')
const result=aggregate(doc.jobs,doc)
assert.deepEqual(result,doc)
assert.equal(result.counts.HIDDEN,3)
assert.equal(result.counts.PASS,42)
assert.equal(markdown(result,true),source('md'))
assert.equal(markdown(result),source('zh.md'))
console.log('15 sessions, both summaries reproduced')
