import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { spawnSync } from 'node:child_process'
import { probe, markdown } from '../probe.mjs'

const secret = 'test-bearer-secret'
const init = { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: secret, version: '1' } }
const tool = name => ({ name, description: secret, inputSchema: { type: 'object', description: secret } })
const frame = (msg, result) => JSON.stringify({ jsonrpc: '2.0', id: msg.id, result })
async function fixture(t, handler) {
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    handler(req, res, body && JSON.parse(body))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.close(); server.closeAllConnections() })
  return { url: 'http://127.0.0.1:' + server.address().port + '/mcp?key=' + secret, token: secret, timeout: 1000 }
}
test('HTTP session, auth, negotiated version, SSE chunks, pagination, assertion, DELETE and redaction', async t => {
  const methods = []
  const opts = await fixture(t, (req, res, msg) => {
    assert.equal(req.headers.authorization, 'Bearer ' + secret)
    methods.push(msg.method || req.method)
    if (msg.method === 'initialize') {
      res.writeHead(200, { 'Mcp-Session-Id': secret, 'Content-Type': 'application/json; charset=UTF-8' })
      return res.end(frame(msg, init))
    }
    assert.equal(req.headers['mcp-session-id'], secret)
    assert.equal(req.headers['mcp-protocol-version'], init.protocolVersion)
    if (req.method === 'DELETE') return res.writeHead(204).end()
    if (!msg.id) return res.writeHead(202).end()
    const result = msg.method === 'tools/list'
      ? msg.params.cursor ? { tools: [tool(secret)] } : { tools: [tool('sum')], nextCursor: secret }
      : { content: [{ type: 'text', text: '一二三' + secret }] }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    res.write(': hello\r\n\r\ndata: {"jsonrpc":"2.0","method":"notifications/message"}\n\n')
    const bytes = Buffer.from('event: message\r\ndata: ' + frame(msg, result) + '\r\n\r\n')
    res.write(bytes.subarray(0, 31))
    res.write(bytes.subarray(31))
  })
  const report = await probe({ ...opts, call: 'sum', args: { key: secret }, contains: '三' })
  assert.equal(report.ok, true)
  assert.equal(report.tools.length, 2)
  assert.deepEqual(methods, ['initialize','notifications/initialized','tools/list','tools/list','tools/call','DELETE'])
  assert.ok(!(markdown(report) + JSON.stringify(report)).includes(secret))
})

test('legacy endpoint SSE and 202 posts', async t => {
  let stream
  const opts = await fixture(t, (req, res, msg) => {
    if (req.method === 'GET') {
      stream = res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      return stream.write('event: endpoint\ndata: /messages?session=123\n\n')
    }
    assert.equal(req.url, '/messages?session=123')
    res.writeHead(202).end()
    if (msg.id) stream.write('data: ' + frame(msg, msg.method === 'initialize' ? init : { tools: [] }) + '\n\n')
  })
  const r = await probe({ ...opts, transport: 'sse' })
  assert.ok(r.ok)
  assert.equal(r.steps.length, 3)
})
test('reject cross-origin legacy endpoint', async t => {
  const opts = await fixture(t, (_, res) => res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    .end('event: endpoint\ndata: https://example.invalid/\n\n'))
  assert.equal((await probe({ ...opts, transport: 'sse' })).steps[0].code, 'ENDPOINT')
})
for (const [name, response] of Object.entries({
  HTTP_401: res => res.writeHead(401).end(secret),
  HTTP_302: res => res.writeHead(302, { Location: '/new' }).end(),
  MIME: res => res.end('oops'),
  ID: res => res.writeHead(200, { 'Content-Type': 'application/json' }).end(frame({ id: '1' }, init)),
  JSON: res => res.writeHead(200, { 'Content-Type': 'application/json' }).end('oops'),
  VERSION: res => res.writeHead(200, { 'Content-Type': 'application/json' }).end(frame({ id: 1 }, { ...init, protocolVersion: 'bad' })),
  TIMEOUT: () => {}
})) test(name, async t => {
  const opts = await fixture(t, (_, res) => response(res))
  const report = await probe({ ...opts, timeout: name === 'TIMEOUT' ? 80 : 1000 })
  assert.equal(report.ok, false)
  assert.equal(report.steps[0].code, name)
  assert.ok(!JSON.stringify(report).includes(secret))
})
for (const code of ['DUPLICATE','CURSOR','MISSING','LIST']) test(code, async t => {
  const opts = await fixture(t, (_, res, msg) => {
    if (!msg.id) return res.writeHead(202).end()
    const list = {
      DUPLICATE: { tools: [tool('x'), tool('x')] },
      CURSOR: { tools: [], nextCursor: '1' },
      MISSING: { tools: [] },
      LIST: { tools: [{}] }
    }
    assert.notEqual(msg.method, 'tools/call')
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(frame(msg, msg.method === 'initialize' ? init : list[code]))
  })
  const report = await probe({ ...opts, call: 'x' })
  assert.equal(report.steps.at(-1).code, code)
})
function cli(...args) {
  return spawnSync(process.execPath, ['cli.mjs', '--json', ...args], { cwd: new URL('../', import.meta.url), encoding: 'utf8', timeout: 4000 })
}
test('stdio demo', () => {
  const result = cli('--demo')
  assert.equal(result.status, 0)
  assert.equal(JSON.parse(result.stdout).steps.length, 4)
})
test('stdio assertion failure, tool errors and invalid arguments', () => {
  const result = cli('--call', 'add', '--args', '{"a":1,"b":3}', '--contains', secret, '--', process.execPath, 'demo.mjs')
  assert.equal(result.status, 1)
  assert.equal(JSON.parse(result.stdout).steps.at(-1).code, 'ASSERTION')
  assert.ok(!result.stdout.includes(secret))
  const bad = cli('--call', 'add', '--', process.execPath, 'demo.mjs')
  assert.equal(JSON.parse(bad.stdout).steps.at(-1).code, 'TOOL_ERROR')
  assert.equal(cli('--args', '{}', '--demo').status, 2)
})
test('stdio handles process error, EOF and deadline', () => {
  for (const [code, ...args] of [['SPAWN','./missing'],['EOF',process.execPath,'-e',''],['TIMEOUT',process.execPath,'-e','setInterval(()=>{},999)']]) {
    const r = cli('--timeout','200','--',...args)
    assert.equal(JSON.parse(r.stdout).steps[0].code, code)
  }
})
test('CLI creates private Markdown and JSON reports without overwriting', async t => {
  const { mkdtemp, readFile, rm, stat } = await import('node:fs/promises')
  const { fileURLToPath } = await import('node:url')
  const dir = await mkdtemp(fileURLToPath(new URL('./out-', import.meta.url)))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const prefix = dir + '/sample'
  const result = cli('--demo','--out',prefix)
  assert.equal(result.status, 0)
  assert.equal(await readFile(prefix + '.json', 'utf8'), result.stdout)
  assert.match(await readFile(prefix + '.md', 'utf8'), /PASS/)
  if (process.platform !== 'win32') assert.equal((await stat(prefix + '.md')).mode & 0o777, 0o600)
  assert.equal(cli('--demo','--out',prefix).status, 2)
  assert.equal(await readFile(prefix + '.json', 'utf8'), result.stdout)
})
