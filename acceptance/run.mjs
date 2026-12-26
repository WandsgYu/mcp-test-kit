import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execute, digest } from './execute.mjs'
import { rebuild } from './report.mjs'

const [command = 'compare', input] = process.argv.slice(2)
const root = fileURLToPath(new URL('./runs/',import.meta.url))
await mkdir(root,{ recursive:true, mode:0o700 })
async function run(faulty) {
  const dir = await execute(root,faulty)
  const report = await rebuild(dir)
  console.log(dir, report.run.mode, report.metrics)
  return report
}
if (command === 'compare') {
  const a = await run(false), b = await run(true), c = await run(false)
  const expected = ['get_duration:UNIT','get_queued:SCHEMA','get_completed:TOOL_EXECUTION','get_submitted:TIMEOUT',
    'get_indicator_history:MISSING_DATA','get_indicator_metadata:DESCRIPTION']
  const keys = r => r.findings.map(x => x.tool + ':' + x.code)
  const actual = keys(b)
  const detected = expected.filter(x => actual.includes(x))
  const missed = expected.filter(x => !actual.includes(x))
  const extra = [...keys(a), ...actual.filter(x => !expected.includes(x)), ...keys(c)]
  const reports = [a,b,c]
  const independent = new Set(reports.map(x => x.run.id)).size === 3
  const identicalInputs = ['caseHash','serverHash','timeout'].every(field => new Set(reports.map(x => x.run[field])).size === 1)
  const regenerated = await Promise.all(reports.map(async r => {
    const copy = await rebuild(join(root,r.run.id))
    return digest(JSON.stringify(copy)) === digest(JSON.stringify(r))
  }))
  const protocolFailures = reports.flatMap(r => r.protocol.filter(p => p.status === 'FAIL').map(p => r.run.mode + ':' + p.id))
  const ok = !missed.length && !extra.length && independent && identicalInputs && regenerated.every(Boolean)
    && JSON.stringify(protocolFailures) === '["faulty:P011"]'
  const summary = { ok, runs:reports.map(r => ({ id:r.run.id, mode:r.run.mode, metrics:r.metrics })),
    expected, detected, missed, extra, unverifiable:[], protocolFailures, independent, identicalInputs, regenerated }
  await writeFile(join(root,a.run.id,'comparison.json'),JSON.stringify(summary,null,2)+'\n',{ flag:'wx' })
  console.log(JSON.stringify(summary,null,2))
  if (!ok) process.exitCode = 1
} else if (command === 'report' && /^[a-f0-9-]{36}$/.test(input)) {
  console.log((await rebuild(join(root,input))).metrics)
} else if (['normal','faulty'].includes(command)) {
  const report = await run(command === 'faulty')
  if (report.findings.length || report.protocol.some(x => x.status === 'FAIL')) process.exitCode = 1
} else throw Error('Usage: node acceptance/run.mjs [compare|normal|faulty|report UUID]')
