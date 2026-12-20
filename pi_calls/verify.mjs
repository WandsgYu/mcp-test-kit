// One portable CI entry point. A failed negative control must match the exact defect.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

for (const faulty of [false,true]) {
  const args = [join(import.meta.dirname, 'check.mjs')]
  if (faulty) args.push('--faulty')
  const outcome = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 120000 })
  process.stdout.write(outcome.stdout ?? '')
  if (outcome.error) throw outcome.error
  assert.equal(outcome.status, faulty ? 1 : 0)
  const rows = outcome.stdout.trim().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(rows.map(row => row.transport), ['stdio','http'])
  for (const row of rows) {
    assert.equal(row.faulty, faulty)
    if (faulty) {
      assert.equal(row.status, 'FAIL')
      assert.equal(row.error, 'VALUE_MISMATCH')
      assert.deepEqual(row.mismatch, {field:'get_price.unit', expected:'元/吨', actual:'元/千克'})
    } else {
      assert.equal(row.status, 'PASS')
      assert.equal(row.calls.length, 8)
      assert.equal(row.terminal, 'agent_settled')
    }
  }
}
