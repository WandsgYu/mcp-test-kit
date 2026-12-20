import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, appendFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { probe } from '../engine/probe.mjs'
import { analyze, conforms } from './checks.mjs'
import { execute } from './execute.mjs'
import { rebuild } from './report.mjs'

test('schema subset validates nested items without coercion', () => {
  const schema = { type:'array', items:{ type:'object', required:['value'], properties:{ value:{ type:'number' } }, additionalProperties:false } }
  assert.ok(conforms([{ value:4 }],schema))
  for (const v of [[{ value:'4' }],[{ value:4, x:true }],[{}],{},null]) assert.equal(conforms(v,schema),false)
})
test('advisory rules flag duplicate descriptions and missing context', () => {
  const t = { name:'get_data', description:'查数据', inputSchema:{ properties:{ q:{ type:'string' } } } }
  const codes = analyze([t,t]).risks.map(x => x.code)
  for (const code of ['DESCRIPTION','OVERLAP','PARAMETER','CONTEXT']) assert.ok(codes.includes(code))
})
test('loopback Streamable HTTP supports paginated discovery, explicit calls and Origin controls', async t => {
  const child = spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url)),'--port','0'],{ env:{} })
  t.after(() => child.kill())
  const [data] = await once(child.stdout,'data')
  const url = String(data).trim()
  const report = await probe({ url,call:'compare_indicators',contains:'25' })
  assert.equal(report.ok,true)
  assert.equal(report.tools.length,8)
  const res = await fetch(url,{ method:'POST', headers:{ Origin:'https://example.invalid' } })
  assert.equal(res.status,403)
})
test('independent runs preserve immutable event records and rebuild identical reports', async t => {
  const root = await mkdtemp(fileURLToPath(new URL('./scratch-',import.meta.url)))
  t.after(() => rm(root,{ recursive:true, force:true }))
  const normal = await execute(root)
  const first = await rebuild(normal)
  assert.equal(first.metrics.passed,10)
  assert.equal(first.metrics.covered,8)
  assert.equal(first.findings.length,0)
  const second = await rebuild(await execute(root,true))
  assert.equal(second.metrics.passed,5)
  assert.deepEqual(second.findings.map(f => f.code).sort(),['DESCRIPTION','MISSING_DATA','SCHEMA','TIMEOUT','TOOL_EXECUTION','UNIT'])
  const third = await rebuild(await execute(root))
  assert.notEqual(first.run.id,third.run.id)
  assert.equal(first.run.caseHash,third.run.caseHash)
  assert.deepEqual(first.metrics.passed,third.metrics.passed)
  const bytes = await readFile(join(normal,'report.md'))
  assert.deepEqual(await rebuild(normal),first)
  assert.deepEqual(await readFile(join(normal,'report.md')),bytes)
  await appendFile(join(normal,'events.jsonl'),'\n')
  await assert.rejects(rebuild(normal),/checksum mismatch/)
})
