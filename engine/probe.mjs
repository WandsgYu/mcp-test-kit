import { createHash } from 'node:crypto'
import { check, Failure, http, stdio } from './transport.mjs'

export const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const object = x => !!x && typeof x === 'object' && !Array.isArray(x)
export const hints = {
  HTTP_401: 'Supply a valid bearer token via --token-env.',
  HTTP_403: 'Check token scopes, endpoint permissions and network allowlists.',
  HTTP_404: 'Check the MCP path and session lifetime.',
  HTTP_405: 'Check the transport. For legacy SSE use --transport sse.',
  HTTP_406: 'Allow both application/json and text/event-stream.',
  HTTP_429: 'Wait for the server rate limit to reset.',
  ACK: 'Return HTTP 202 for accepted notifications and legacy SSE posts.',
  ENDPOINT: 'Send a same-origin endpoint event on the legacy SSE stream.',
  MIME: 'Return application/json or text/event-stream with the matching Content-Type.',
  EOF: 'Check process exit, missing final SSE blank line and proxy disconnects.',
  SPAWN: 'Check the executable path and access permissions.',
  SIZE: 'Reduce message size or page the tool list. Stream limit is 8 MiB.',
  JSON: 'Emit JSON only. Send process logs to stderr.',
  ID: 'Echo the JSON-RPC request id with the original type.',
  RPC: 'Return a JSON-RPC 2.0 response with a result object or error.',
  REVERSE_REQUEST: 'This probe does not handle server-initiated requests.',
  TIMEOUT: 'Check stream flushing and request latency. Increase --timeout if needed.',
  CONNECTION: 'Check DNS, TLS and endpoint reachability.',
  INIT: 'Include serverInfo.name, serverInfo.version and capabilities.',
  VERSION: 'Negotiate a supported MCP protocol revision.',
  SESSION: 'Use printable ASCII without spaces for the session id.',
  CAPABILITY: 'Advertise tools in initialize.result.capabilities.',
  LIST: 'Return a tools array with named entries and object input schemas.',
  DUPLICATE: 'Use unique tool names across all pages.',
  CURSOR: 'Return a fresh string cursor per page and finish within 100 pages.',
  MISSING: 'Use a tool name returned by tools/list.',
  CONTENT: 'Return a content array with typed content blocks.',
  TOOL_ERROR: 'The tool returned isError=true. Review its inputs and server logs.',
  ASSERTION: 'Check the expected substring against the returned text blocks.',
  'RPC_-32602': 'Check the arguments against the tool input schema.'
}
export function fingerprint(schema) {
  const sorted = JSON.stringify(schema, (_, v) => object(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v)
  return createHash('sha256').update(sorted).digest('hex')
}
function safeName(name, token) {
  if ((token && name.includes(token)) || !/^[a-zA-Z0-9._-]{1,128}$/.test(name)) return '[redacted]'
  return name
}
export async function probe(options) {
  const { command, timeout = 10000, call, args = {}, contains, token } = options
  const transport = command ? 'stdio' : options.transport ?? 'http'
  const report = { format: 1, startedAt: new Date().toISOString(), transport,
    ok: false, steps: [], tools: [], warnings: [] }
  const client = command ? stdio(command) : http(options)
  let id = 0
  async function step(method, params, validate, notification = false) {
    const entry = { method, ok: false }
    report.steps.push(entry)
    const start = performance.now()
    let timer
    try {
      const result = await Promise.race([
        client.send({ jsonrpc: '2.0', ...(notification ? {} : { id: ++id }), method, params }),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Failure('TIMEOUT')), timeout) })
      ])
      validate?.(result)
      entry.ok = true
      return result
    } catch (err) {
      if (err.auth) report.auth = err.auth
      entry.code = err instanceof Failure ? err.message : 'CONNECTION'
      entry.fix = hints[entry.code] ?? (entry.code.startsWith('HTTP_')
        ? 'Inspect endpoint and gateway logs for this HTTP status.'
        : 'Inspect the server JSON-RPC error for this method.')
      throw err
    } finally {
      clearTimeout(timer)
      entry.ms = Math.round(performance.now() - start)
    }
  }
  try {
    const init = await step('initialize', {
      protocolVersion: versions[0], capabilities: {}, clientInfo: { name: 'mcpservertest', version: '0.1.0' }
    }, r => {
      check(versions.includes(r.protocolVersion), 'VERSION')
      report.protocol = r.protocolVersion
      check(typeof r.serverInfo?.name === 'string' && typeof r.serverInfo.version === 'string' && object(r.capabilities), 'INIT')
    })
    await step('notifications/initialized', undefined, null, true)
    if (!object(init.capabilities.tools)) {
      report.steps.push({ method: 'capabilities.tools', ms: 0, ok: false, code: 'CAPABILITY', fix: hints.CAPABILITY })
      return report
    }
    const names = new Set(), cursors = new Set()
    let cursor
    do {
      await step('tools/list', cursor === undefined ? {} : { cursor }, r => {
        check(Array.isArray(r.tools), 'LIST')
        for (const t of r.tools) {
          check(typeof t?.name === 'string' && t.name && t.inputSchema?.type === 'object', 'LIST')
          check(!names.has(t.name), 'DUPLICATE')
          names.add(t.name)
          report.tools.push({ name: safeName(t.name, token), inputSha256: fingerprint(t.inputSchema) })
        }
        cursor = r.nextCursor
        if (cursor !== undefined) {
          check(typeof cursor === 'string' && !cursors.has(cursor) && cursors.size < 99, 'CURSOR')
          cursors.add(cursor)
        }
      })
    } while (cursor !== undefined)
    if (call) {
      report.call = { name: safeName(call, token), assertion: contains === undefined ? 'success' : 'text contains' }
      if (!names.has(call)) {
        report.steps.push({ method: 'tools/call', ms: 0, ok: false, code: 'MISSING', fix: hints.MISSING })
        return report
      }
      await step('tools/call', { name: call, arguments: args }, r => {
        check(!r.isError, 'TOOL_ERROR')
        check(Array.isArray(r.content) && r.content.every(c => typeof c?.type === 'string'
          && (c.type !== 'text' || typeof c.text === 'string')), 'CONTENT')
        report.call.blocks = r.content.length
        if (contains !== undefined) check(r.content.some(c => c.type === 'text' && c.text.includes(contains)), 'ASSERTION')
      })
    }
    report.ok = true
  } catch (err) {
    if (!report.steps.at(-1)?.code) throw err
  } finally {
    const warning = await client.close()
    if (warning) report.warnings.push(warning)
  }
  return report
}

export function markdown(r) {
  const lines = ['# MCP Server Test · ' + (r.ok ? 'PASS' : 'FAIL'), '',
    [r.startedAt, r.transport, r.protocol].filter(Boolean).join(' · '), '',
    '| Method | Result | ms |', '| --- | --- | ---: |']
  for (const s of r.steps) lines.push('| ' + s.method + ' | ' + (s.ok ? 'PASS' : s.code) + ' | ' + s.ms + ' |')
  for (const s of r.steps) if (s.fix) lines.push('', '**Next step**  ', s.fix)
  if (r.call) lines.push('', 'Call `' + r.call.name + '` · ' + r.call.assertion)
  if (r.tools.length) {
    lines.push('', '## Tools', '', '| Name | Input schema SHA-256 |', '| --- | --- |')
    for (const t of r.tools) lines.push('| `' + t.name + '` | `' + t.inputSha256 + '` |')
  }
  for (const warning of r.warnings) lines.push('', 'Warning · ' + warning)
  return lines.join('\n') + '\n'
}
