import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {cases} from '../inventory_lab/fixture.mjs'

for(const file of ['hosted','first','mac']){
  const rows=readFileSync(new URL(file+'.jsonl',import.meta.url),'utf8').trim().split('\n').map(JSON.parse)
  const systems=file==='hosted'?['darwin','linux','win32']:['darwin']
  assert.equal(rows.length,systems.length*7)
  for(const os of systems) for(const mode of ['list','default',...Object.keys(cases)]){
    const matches=rows.filter(r=>r.mode===mode&&r.os===os)
    assert.equal(matches.length,1)
    const [row]=matches
    const list=mode==='list',ask=mode==='default',first=file==='first'
    assert.equal(row.environment,file==='hosted'?'github-hosted':'local')
    assert.equal(row.version,'0.30.9')
    assert.equal(row.stage,first&&ask?'verify':'complete')
    assert.equal(row.error,first&&ask?'CHECK':undefined)
    assert.deepEqual(row.chain,list?[]:['search','call','answer'])
    if(!first)assert.deepEqual(row.auxiliary,list?[]:ask?['schema','after']:['after'])
    const expected=['initialize','notifications/initialized']
    if(!list)expected.push('prompts/list','resources/list','tools/list')
    if(ask)assert.equal(row.refused,true)
    if(!ask&&!list){
      expected.push('tools/call')
      assert.deepEqual(row.sent,cases[mode])
      assert.deepEqual(row.received,[...new Set([...cases[mode]].reverse())])
    }else assert.equal(row.received,undefined)
    assert.deepEqual(row.trace,expected)
  }
}
console.log('Qwen Code · 21 hosted + 14 local observations including the first harness failure')
