import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFile, mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir, release } from 'node:os'
import { join, dirname } from 'node:path'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'

assert.equal(process.platform, 'darwin', 'This experiment requires macOS sandbox-exec')
const run = promisify(execFile)
const root = await realpath(await mkdtemp(join(tmpdir(), 'mcp-codebuddy-')))
const home = join(root, 'home')
const config = join(home, '.codebuddy')
const cwd = join(root, 'project')
const fixture = join(root, 'fixture.mjs')
const env = {
  HOME: home, TMPDIR: home, PATH: [dirname(process.execPath), '/usr/bin', '/bin'].join(':'),
  CODEBUDDY_CONFIG_DIR: config, DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1'
}
const profile = `(version 1)
(allow default)
(deny file-read* file-write* (subpath "/Users"))
(deny network*)
(allow network-bind network-inbound (local ip "localhost:*"))
(allow network-outbound (remote ip "localhost:*"))
(deny mach-lookup (global-name "com.apple.securityd"))`
const cli = join(root, 'node_modules/.bin/codebuddy')
async function cb(...args) {
  const { stdout } = await run('/usr/bin/sandbox-exec', ['-p', profile, process.execPath, cli, ...args],
    { cwd, env, timeout: 30000, killSignal: 'SIGKILL' })
  return stdout.trim()
}
let server
try {
  assert(!root.startsWith('/Users/') && !process.execPath.startsWith('/Users/'),
    'Use Node and TMPDIR outside /Users to keep the sandbox policy intact')
  await mkdir(config, { recursive: true })
  await mkdir(cwd)
  for (const file of ['package.json', 'package-lock.json']) {
    await copyFile(join(import.meta.dirname, file), join(root, file))
  }
  await copyFile(join(import.meta.dirname, '../lab/fixture.mjs'), fixture)
  const fixtureSha256 = createHash('sha256').update(await readFile(fixture)).digest('hex')
  await run('npm', ['ci', '--omit=optional', '--ignore-scripts', '--no-audit', '--no-fund'],
    { cwd: root, env: { ...env, PATH: process.env.PATH }, timeout: 180000 })
  const version = await cb('--version')
  assert.equal(version, '2.191.3')
  const trace = transport => join(root, transport + '.jsonl')
  server = spawn(process.execPath, [fixture, 'http', trace('http')], { cwd, env, stdio: ['ignore','pipe','inherit'] })
  const lines = createInterface({ input: server.stdout })
  const [url] = await once(lines, 'line', { signal: AbortSignal.timeout(10000) })
  lines.close()
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/mcp$/)
  const mcpServers = {
    labstdio: { type: 'stdio', command: process.execPath, args: [fixture, 'stdio', trace('stdio')] },
    labhttp: { type: 'http', url }
  }
  await writeFile(join(config, '.mcp.json'), JSON.stringify({ mcpServers }))
  const status = await cb('mcp', 'list')
  for (const transport of ['stdio', 'http']) {
    const id = 'lab' + transport
    const line = status.split('\n').find(s => s.startsWith(id + ':'))
    assert(line?.endsWith('✓ Connected'), 'Expected Connected for ' + id)
    const events = (await readFile(trace(transport), 'utf8')).trim().split('\n').map(s => JSON.parse(s))
    assert.deepEqual(events, [
      {method:'initialize', protocolVersion:'2025-11-25', client:id},
      {method:'notifications/initialized'},
      {method:'tools/list'}
    ])
    console.log(JSON.stringify({
      timestamp: new Date().toISOString(), client: 'codebuddy', version,
      os: process.platform, release: release(), arch: process.arch, node: process.version,
      command: 'codebuddy mcp list', transport, status: 'Connected', events, fixtureSha256
    }))
  }
} finally {
  if (server && server.exitCode === null && server.signalCode === null) {
    const closed = once(server, 'close')
    server.kill()
    await closed
  }
  await rm(root, { recursive:true, force:true, maxRetries:3 })
}
