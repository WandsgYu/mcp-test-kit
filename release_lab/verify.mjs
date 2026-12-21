import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const groups={
  sep:['0.85.0','2.143.1'],oct:['1.0.0','2.161.1'],nov:['1.5.0','2.179.2'],
  dec:['1.8.0','2.188.1'],current:['1.10.0','2.191.3']
}
const pages={single:[8],paged:[4,4],empty:[4,0,4]}
for(const [run,replay] of [['50710252198',false],['50711092927',true]]){
  const rows=readFileSync(new URL(run+'.jsonl',import.meta.url),'utf8').trim().split('\n').map(JSON.parse)
  assert.equal(rows.length,replay?36:90)
  for(const group of replay?['oct']:Object.keys(groups))
  for(const os of ['darwin','linux','win32'])
  for(const client of ['pi','workbuddy'])
  for(const [layout,sizes] of Object.entries(pages))
  for(const filter of !replay?[undefined]:client==='pi'?['pattern','exact','auto']:['pattern']){
    const matches=rows.filter(r=>r.group===group&&r.os===os&&r.client===client&&r.layout===layout&&r.filter===filter)
    assert.equal(matches.length,1)
    const [row]=matches
    const pi=client==='pi',early=group==='sep',oct=group==='oct'
    assert.equal(row.version,groups[group][pi?0:1])
    assert.equal(row.blocked,0)
    const failed=!pi&&oct&&!replay
    assert.equal(row.stage,failed?'session':pi&&early?'no-list':'complete')
    assert.equal(row.rounds,failed?0:1)
    assert.deepEqual(row.requested,failed||pi&&early?[]:pi?sizes.map((_,i)=>i+1):early||oct?[1,1]:[1])
    if(failed){
      assert.equal(row.error,'EXIT')
      assert.equal(row.matched,undefined)
      continue
    }
    const missing=pi&&(early||oct&&(!filter||filter==='pattern'))
    assert.equal(row.total,8)
    assert.equal(row.matched,missing?0:pi?8:sizes[0])
    assert.deepEqual(row.exposure.map(x=>x.visible),sizes.map((size,i)=>missing||!pi&&i>0?0:size))
  }
}
console.log('Catalog study · 90 initial + 36 follow-up attempts')
