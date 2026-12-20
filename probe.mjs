// Browser-native MCP Streamable HTTP client. Discovery only.
const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v)
class Failure extends Error {}
function check(value, code) { if (!value) throw new Failure(code) }

function target(input) {
  let url
  try { url = new URL(input) } catch { throw new Failure('INVALID_URL') }
  const local = ['localhost','127.0.0.1','[::1]'].includes(url.hostname)
  check(!url.username && !url.password && !url.hash &&
    (url.protocol === 'https:' || (local && url.protocol === 'http:')), 'INVALID_URL')
  return url.href
}

async function fingerprint(schema) {
  let sorted
  try {
    sorted = JSON.stringify(schema, (_, v) => object(v)
      ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v)
  } catch { throw new Failure('LIST') }
  const bytes = new TextEncoder().encode(sorted)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2, '0')).join('')
}

function rpc(text, id) {
  let msg
  try { msg = JSON.parse(text) } catch { throw new Failure('JSON') }
  check(msg?.jsonrpc === '2.0', 'RPC')
  if (typeof msg.method === 'string') {
    check(!('id' in msg), 'REVERSE_REQUEST')
    return
  }
  check(msg.id === id, 'ID')
  if ('error' in msg) {
    check(Number.isSafeInteger(msg.error?.code), 'RPC')
    throw new Failure('RPC_' + msg.error.code)
  }
  check(object(msg.result), 'RPC')
  return msg.result
}

async function decode(response, id) {
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  const sse = type === 'text/event-stream'
  check(sse || type === 'application/json', 'MIME')
  check(response.body, 'EOF')
  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let text = '', data = [], name = '', total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      total += value?.byteLength ?? 0
      check(total <= 4 * 1024 * 1024, 'SIZE')
      try { text += decoder.decode(value, { stream: !done }) }
      catch { throw new Failure('JSON') }
      if (sse) {
        const lines = text.split(/\r?\n/)
        text = lines.pop()
        for (const line of lines) {
          if (line.startsWith('event:')) name = line.slice(6).trim()
          else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''))
          else if (!line) {
            const raw = data.join('\n')
            if (raw && (!name || name === 'message')) {
              const result = rpc(raw, id)
              if (result) return result
            }
            data = []
            name = ''
          }
        }
      }
      if (done) {
        check(!sse && text, 'EOF')
        const result = rpc(text, id)
        check(result, 'RPC')
        return result
      }
    }
  } finally {
    reader.cancel().catch(() => {})
  }
}

export async function probe({ url, token, signal, onStep, timeout = 10000 } = {}) {
  const report = { format: 1, startedAt: new Date().toISOString(), transport: 'http',
    ok: false, steps: [], tools: [], warnings: [] }
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream'
  }
  if (token) headers.Authorization = 'Bearer ' + token
  const base = { headers, redirect: 'error', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' }
  const deadline = AbortSignal.timeout(60000)
  let endpoint, nextId = 1
  async function step(method, params, validate, notify = false) {
    const entry = { method, ok: false }
    const start = performance.now()
    const timer = AbortSignal.timeout(Math.min(60000, Math.max(1, Math.trunc(timeout) || 10000)))
    const combined = AbortSignal.any([timer, deadline, signal].filter(Boolean))
    let res
    try {
      combined.throwIfAborted()
      endpoint ??= target(url)
      const id = notify ? undefined : nextId++
      res = await fetch(endpoint, { ...base, method: 'POST', signal: combined,
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) })
      check(res.ok, 'HTTP_' + res.status)
      if (method === 'initialize' && res.headers.has('mcp-session-id')) {
        const session = res.headers.get('mcp-session-id')
        check(/^[!-~]+$/.test(session), 'SESSION')
        headers['Mcp-Session-Id'] = session
      }
      if (notify) check(res.status === 202, 'ACK')
      else await validate(await decode(res, id))
      combined.throwIfAborted()
      entry.ok = true
    } catch (error) {
      entry.code = signal?.aborted ? 'CANCELLED' : combined.aborted ? 'TIMEOUT'
        : error instanceof Failure ? error.message : 'CONNECTION'
      throw error
    } finally {
      if (res?.body && !res.body.locked) res.body.cancel().catch(() => {})
      entry.ms = Math.round(performance.now() - start)
      report.steps.push(entry)
      onStep?.({ ...entry })
    }
  }
  try {
    let advertised
    await step('initialize', {
      protocolVersion: versions[0], capabilities: {}, clientInfo: { name: 'mcpservertest', version: '0.1.0' }
    }, r => {
      check(versions.includes(r.protocolVersion), 'VERSION')
      check(typeof r.serverInfo?.name === 'string' && typeof r.serverInfo.version === 'string' && object(r.capabilities), 'INIT')
      report.protocol = headers['MCP-Protocol-Version'] = r.protocolVersion
      advertised = object(r.capabilities.tools)
    })
    await step('notifications/initialized', undefined, null, true)
    if (!advertised) {
      const entry = { method: 'capabilities.tools', ms: 0, ok: false, code: 'CAPABILITY' }
      report.steps.push(entry)
      onStep?.({ ...entry })
      return report
    }
    const cursors = new Set(), names = new Set()
    let cursor
    do {
      await step('tools/list', cursor === undefined ? {} : { cursor }, async r => {
        check(Array.isArray(r.tools), 'LIST')
        check(names.size + r.tools.length <= 2000, 'SIZE')
        for (const t of r.tools) {
          check(typeof t?.name === 'string' && t.name && t.inputSchema?.type === 'object', 'LIST')
          check(!names.has(t.name), 'DUPLICATE')
          names.add(t.name)
          const valid = /^[a-zA-Z0-9._-]{1,128}$/.test(t.name) && !(token && t.name.includes(token))
          report.tools.push({ name: valid ? t.name : '[redacted]', inputSha256: await fingerprint(t.inputSchema) })
        }
        cursor = r.nextCursor
        if (cursor !== undefined) {
          check(typeof cursor === 'string' && !cursors.has(cursor) && cursors.size < 99, 'CURSOR')
          cursors.add(cursor)
        }
      })
    } while (cursor !== undefined)
    report.ok = true
  } catch {
    // The failed step already contains an allowlisted error code.
  } finally {
    if (headers['Mcp-Session-Id'] && !signal?.aborted) {
      try {
        const res = await fetch(endpoint, { ...base, method: 'DELETE', signal: AbortSignal.timeout(1000) })
        res.body?.cancel().catch(() => {})
        if (!res.ok && res.status !== 405) report.warnings.push('SESSION_CLOSE')
      } catch { report.warnings.push('SESSION_CLOSE') }
    }
  }
  return report
}
