import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { parsePageSizes, anonymousPages, markdown } from './pages.mjs'

test('JSON integer pages only',()=>{
  assert.deepEqual(parsePageSizes(' [1, 0, 3] '),[1,0,3])
  assert.deepEqual(parsePageSizes('[32]'),[32])
  assert.equal(parsePageSizes('[1,1,1,1,1,1,1,1]').length,8)
  for(const s of ['[]','[0]','[33]','[-1,2]','[1,02]','["4"]','[4.0]','[1e1]',
    '[1,1,1,1,1,1,1,1,1]','[4,29]','[true]','{"pages":[4,4]}','http://127.0.0.1:44321/mcp',
    '[{"name":"inventory"}]','[4,4];ls','[1]'+' '.repeat(130)]) {
    assert.throws(()=>parsePageSizes(s),/分页数组/)
  }
})

test('same anonymous identities across page breaks',()=>{
  const pages=anonymousPages([2,0,3])
  assert.deepEqual(pages.map(p=>p.length),[2,0,3])
  assert.deepEqual(pages.flat(),anonymousPages([5])[0])
  assert.equal(new Set(anonymousPages([32]).flat()).size,32)
})

test('extra arguments are refused without echoing personal input',()=>{
  const res=spawnSync(process.execPath,['pages.mjs','[1]','private_name'],{cwd:import.meta.dirname,encoding:'utf8'})
  assert.equal(res.status,1)
  assert.equal(res.stdout,'')
  assert.match(res.stderr,/分页数组/)
  assert.doesNotMatch(res.stderr,/private_name/)
})

test('report remains compatible with portal numeric privacy checks',()=>{
  const row={client:'pi',version:'1.10.0',requestedPages:[1],mode:'direct',matched:1,total:1,arch:'arm64',
    exposure:[{count:1,missingPositions:[]}],timestamp:'2026-12-21T12:34:56Z'}
  const result=markdown([1],[[row]])
  assert.doesNotMatch(result,/\d(?:[ ()+\-]*\d){9,}|:\/\/|item_/)
  assert.match(result,/匿名空参数 Schema/)
  assert.match(result,/1\/1/)
})
