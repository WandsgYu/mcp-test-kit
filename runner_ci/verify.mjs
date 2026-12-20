import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {compare,fixedPlan} from './run.mjs'
import {validate} from '../universal/plan.mjs'

const planHash=validate(await fixedPlan())
const times=new Set()
for(const run of ['50692311584','50692657586','50692858623']){
 const last=run==='50692858623'
 let posts=0,calls=0,hidden=0,blocked=0
 for(const [platform,os] of Object.entries({macos:'darwin',windows:'win32',ubuntu:'linux'})){
  const file=new URL('archive/'+run+'/'+platform+'.jsonl',import.meta.url)
  const rows=readFileSync(file,'utf8').trim().split(/\r?\n/).map(JSON.parse)
  assert.deepEqual(rows.map(r=>[r.client,r.layout]),[['pi','paged'],['pi','merged'],['workbuddy','paged'],['workbuddy','merged']])
  for(const r of rows){
   const failed=!last&&r.os==='darwin'&&r.client==='pi'
   const gap=r.client==='workbuddy'&&r.layout==='paged'
   assert.equal(r.os,os)
   assert.equal(r.origin,'public-https')
   assert.equal(r.planHash,planHash)
   assert.equal(r.inference,false)
   assert.equal(r.driver,'scripted-local-sse')
   assert.equal(r.isolation,os==='darwin'&&(!last||r.client==='workbuddy')?'sandbox-exec':'hosted-temp-home')
   assert(!times.has(r.startedAt))
   times.add(r.startedAt)
   const expected={passed:failed?0:gap?2:3,ok:!(failed||gap),comparison:failed?'REGRESSION':gap?'KNOWN_PAGE_GAP':'ALL_PASS'}
   assert.deepEqual(compare(r),expected)
   for(const k in expected)assert.equal(r[k],expected[k])
   if(failed){
    assert.equal(r.requests,0)
    assert.equal(r.error,'CLIENT_OR_GATEWAY')
   }
   for(const [i,item] of r.results.entries()){
    if(failed){
     assert.equal(item.code,'BLOCKED');assert.equal(item.attempted,false)
     blocked++
    }else if(gap&&i===2){
     assert.equal(item.code,'NOT_VISIBLE');assert.equal(item.attempted,false)
     hidden++
    }else{
     assert.equal(item.upstreamValue,['元/吨',860,3][i])
     assert.equal(item.clientValue,item.upstreamValue)
     assert.equal(item.attempted,true)
     calls++
    }
   }
   posts+=r.requests
  }
 }
 assert.deepEqual({calls,posts,hidden,blocked},{calls:last?33:27,posts:last?147:121,hidden:3,blocked:last?0:6})
 console.log({run,calls,posts,hidden,blocked})
}
