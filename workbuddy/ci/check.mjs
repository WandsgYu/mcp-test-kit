// Run only the Code CLI's MCP health check. No task prompt or login.
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { release, tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { promisify, stripVTControlCharacters } from 'node:util'

const run = promisify(execFile)
const cli = join(import.meta.dirname, '../node_modules/@tencent-ai/codebuddy-code/bin/codebuddy')
const source = join(import.meta.dirname, '../../lab/fixture.mjs')
const fixtureSha256 = createHash('sha256').update(await readFile(source)).digest('hex')

async function discover(transport, report) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'wb-ci-')))
  const home = join(root, 'home')
  const cwd = join(root, 'project')
  const config = join(home, '.codebuddy')
  const fixture = join(root, 'fixture.mjs')
  const trace = join(root, 'events.jsonl')
  const env = {
    HOME: home, USERPROFILE: home, TMP: root, TEMP: root, TMPDIR: root,
    CODEBUDDY_CONFIG_DIR: config, DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1',
    NO_COLOR: '1', CI: 'true'
  }
  const search = [dirname(process.execPath)]
  if (process.platform === 'win32') {
    for (const key of ['SYSTEMROOT','WINDIR','COMSPEC','PATHEXT']) env[key] = process.env[key]
    search.push(join(env.SYSTEMROOT, 'System32'))
    env.APPDATA = env.LOCALAPPDATA = home
  } else {
    search.push('/usr/bin', '/bin')
  }
  env.PATH = search.join(delimiter)
  async function cb(...args) {
    const { stdout } = await run(process.execPath, [cli, ...args], {
      cwd, env, timeout: 45000, killSignal: 'SIGKILL'
    })
    return stripVTControlCharacters(stdout).trim()
  }

  let server
  try {
    await mkdir(config, { recursive: true })
    await mkdir(cwd)
    await copyFile(source, fixture)
    report.stage = 'version'
    const version = await cb('--version')
    assert.equal(version, '2.191.3')
    report.version = version
    report.stage = 'fixture'
    let endpoint
    if (transport === 'http') {
      server = spawn(process.execPath, [fixture, 'http', trace], {
        cwd, env, stdio: ['ignore', 'pipe', 'ignore']
      })
      const lines = createInterface({ input: server.stdout })
      const [url] = await once(lines, 'line', { signal: AbortSignal.timeout(10000) })
      lines.close()
      assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/mcp$/)
      endpoint = { type: 'http', url }
    } else {
      endpoint = { type: 'stdio', command: process.execPath, args: [fixture, 'stdio', trace] }
    }
    const id = 'lab' + transport
    await writeFile(join(config, '.mcp.json'), JSON.stringify({ mcpServers: { [id]: endpoint } }))
    report.stage = 'mcp-list'
    const output = await cb('mcp', 'list')
    const status = output.split(/\r?\n/).find(line => line.startsWith(id + ':'))
    report.connected = /\bConnected$/.test(status?.trim() ?? '')
    report.stage = 'events'
    report.events = (await readFile(trace, 'utf8')).trim().split('\n').map(line => JSON.parse(line))
    assert.deepEqual(report.events, [
      { method: 'initialize', protocolVersion: '2025-11-25', client: id },
      { method: 'notifications/initialized' },
      { method: 'tools/list' }
    ])
    report.stage = 'health'
    assert(report.connected)
    report.stage = 'cleanup'
  } finally {
    if (server && server.exitCode === null && server.signalCode === null) {
      const closed = once(server, 'close')
      server.kill()
      await closed
    }
    await rm(root, { recursive: true, force: true, maxRetries: 5 })
  }
}

for (const transport of ['stdio', 'http']) {
  const report = {
    timestamp: new Date().toISOString(), client: 'codebuddy', command: 'codebuddy mcp list',
    os: process.platform, release: release(), arch: process.arch, node: process.version,
    fixtureSha256, transport, stage: 'setup'
  }
  try {
    await discover(transport, report)
    report.stage = 'complete'
    report.status = 'Connected'
  } catch (err) {
    report.status = 'Failed'
    report.error = err.code ?? err.name
    process.exitCode = 1
  }
  console.log(JSON.stringify(report))
}
