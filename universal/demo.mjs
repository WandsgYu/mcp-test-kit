import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const cwd = fileURLToPath(new URL('./',import.meta.url))
const directory = join(cwd,'runs',crypto.randomUUID())
await mkdir(directory,{recursive:true,mode:0o700})
const plan = JSON.parse(await readFile(join(cwd,'copper.json')))
const config = join(directory,'plan.json')
let port = 0, previous
for (const phase of ['normal','faulty','restored']) {
  const faulty = phase === 'faulty'
  const server = spawn(process.execPath,['../acceptance/server.mjs','--port',String(port),...(faulty ? ['--faulty'] : [])],{cwd,env:{}})
  try {
    const endpoint = await Promise.race([once(server.stdout,'data').then(([b]) => String(b).trim()),once(server,'exit').then(() => { throw Error('Could not start fixture') })])
    if (!port) {
      port = new URL(endpoint).port
      plan.endpoint = endpoint
      await writeFile(config,JSON.stringify(plan,null,2)+'\n',{flag:'wx',mode:0o600})
    }
    assert.equal(plan.endpoint,endpoint)
    const dir = join(directory,phase)
    const cli = spawn(process.execPath,['run.mjs',config,'--out',dir,...(previous ? ['--baseline',previous] : [])],{cwd,env:{},stdio:'inherit'})
    const [code] = await once(cli,'exit')
    assert.equal(code,faulty ? 1 : 0)
    previous = join(dir,'report.json')
    const report = JSON.parse(await readFile(previous))
    assert.ok(report.complete)
    assert.equal(report.counts.PASS,faulty ? 5 : 10)
    if (phase !== 'normal') assert.equal(report.results.filter(x => x.change === (faulty ? 'REGRESSION' : 'RECOVERED')).length,5)
  } finally {
    if (server.exitCode === null) {
      const stopped = once(server,'exit')
      server.kill()
      await stopped
    }
  }
}
