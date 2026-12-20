import { strict as assert } from 'node:assert'
import { execFile, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { release, tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { promisify } from 'node:util'
import { createHash } from 'node:crypto'

const fixture = join(import.meta.dirname, '..', 'lab', 'fixture.mjs')
const cli = join(import.meta.dirname, 'node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js')
const fixtureSha256 = createHash('sha256').update(await readFile(fixture)).digest('hex')

async function discover(transport) {
  const cwd = await mkdtemp(join(tmpdir(), 'pi-discovery-'))
  const trace = join(cwd, 'trace.jsonl')
  const env = {
    HOME: cwd, USERPROFILE: cwd, TMP: cwd, TEMP: cwd, TMPDIR: cwd,
    PATH: dirname(process.execPath), PI_OFFLINE: '1', PI_CODING_AGENT_DIR: join(cwd, '.pi/agent')
  }
  for (const key of ['SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATHEXT']) {
    if (process.env[key]) env[key] = process.env[key]
  }
  const pi = async (...args) => (await promisify(execFile)(process.execPath, [cli, ...args],
    { cwd, env, timeout: 30000, killSignal: 'SIGKILL' })).stdout.trim()
  let server
  try {
    const version = await pi('--version')
    assert.equal(version, '1.10.0')
    if (transport === 'stdio') {
      await pi('mcp', 'add', 'lab', '--', process.execPath, fixture, 'stdio', trace)
    } else {
      server = spawn(process.execPath, [fixture, 'http', trace], { cwd, env, stdio: ['ignore', 'pipe', 'inherit'] })
      const lines = createInterface({ input: server.stdout })
      const [url] = await once(lines, 'line', { signal: AbortSignal.timeout(10000) })
      lines.close()
      assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/mcp$/)
      await pi('mcp', 'add', 'lab', '--url', url)
    }
    const { servers, errors } = JSON.parse(await pi('mcp', 'list', '--json'))
    assert.deepEqual(errors, [])
    assert.equal(servers.length, 1)
    const [lab] = servers
    assert.equal(lab.name, 'lab')
    assert.equal(lab.state, 'connected')
    assert.deepEqual(lab.tools, ['sum'])
    const events = (await readFile(trace, 'utf8')).trim().split('\n').map(line => JSON.parse(line))
    const methods = events.map(e => e.method)
    assert.deepEqual(methods, ['initialize', 'notifications/initialized', 'tools/list'])
    assert.equal(events[0].client, 'pi')
    assert.equal(events[0].protocolVersion, '2025-11-25')
    return {
      client: 'pi', version, os: process.platform, release: release(), arch: process.arch,
      node: process.version, transport, protocol: events[0].protocolVersion,
      methods, tools: lab.tools, exposure: lab.exposure, result: 'discovered',
      fixtureSha256, timestamp: new Date().toISOString()
    }
  } finally {
    if (server && server.exitCode === null && server.signalCode === null) {
      const closed = once(server, 'close')
      server.kill()
      await closed
    }
    await rm(cwd, { recursive: true, force: true, maxRetries: 5 })
  }
}

for (const transport of ['stdio', 'http']) {
  try {
    console.log(JSON.stringify(await discover(transport)))
  } catch (error) {
    console.error(transport, error.name, error.code ?? '', error.stack?.split('\n').find(s => s.includes('at discover'))?.match(/:\d+:\d+/)?.[0] ?? '')
    process.exitCode = 1
  }
}
