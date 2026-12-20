import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {compare} from './run.mjs'

assert.equal(process.argv.length,2)
const rows=readFileSync(join(import.meta.dirname,'result.jsonl'),'utf8').trim().split('\n').map(line=>JSON.parse(line))
assert.deepEqual(rows.map(r=>[r.client,r.layout]),[['pi','paged'],['pi','merged'],['workbuddy','paged'],['workbuddy','merged']])
console.log('## Public synthetic copper · local MCP relay and scripted model\n')
console.log('| Client | Directory | Pages read | Tools in first turn | Calls | Checks | Baseline |')
console.log('|---|---|---:|---:|---:|---:|---|')
for(const row of rows){
  assert.equal(row.origin,'public-https')
  assert.equal(row.driver,'scripted-local-sse')
  const {passed,comparison}=compare(row)
  assert.equal(comparison,row.comparison)
  assert.ok(Number.isSafeInteger(row.clientPages))
  assert.ok(row.firstTurnTools===null||Number.isSafeInteger(row.firstTurnTools))
  console.log('| '+[row.client,row.layout,row.clientPages,row.firstTurnTools??'—',row.results.filter(r=>r.attempted).length,passed+'/3',comparison].join(' | ')+' |')
}
console.log('\nKNOWN_PAGE_GAP means C03 was unavailable and skipped. Merged combines the two real pages in the relay. No model inference.')
