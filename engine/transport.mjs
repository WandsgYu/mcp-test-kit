import { spawn } from 'node:child_process'

export class Failure extends Error {}
export function check(value, message) {
  if (!value) throw new Failure(message)
}
const limit = 8 * 1024 * 1024
async function* chunks(stream) {
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let size = 0
  for await (const chunk of stream) {
    size += chunk.byteLength
    check(size <= limit, 'SIZE')
    yield decoder.decode(chunk, { stream: true })
  }
  yield decoder.decode()
}
async function* lines(stream) {
  let tail = ''
  for await (const text of chunks(stream)) {
    const parts = (tail + text).split(/\r?\n/)
    tail = parts.pop()
    yield* parts
  }
  if (tail) yield tail
}
async function* events(stream) {
  let name = 'message', data = []
  for await (const line of lines(stream)) {
    if (!line) {
      if (data.length) yield { name, text: data.join('\n') }
      data = []
      name = 'message'
    } else if (line.startsWith('event:')) name = line.slice(6).trim()
    else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''))
  }
}
async function next(iterator) {
  const { value, done } = await iterator.next()
  check(!done, 'EOF')
  return value
}
function read(text, id) {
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
  check(msg.result && typeof msg.result === 'object' && !Array.isArray(msg.result), 'RPC')
  return msg.result
}

export function stdio(command) {
  const proc = spawn(command[0], command.slice(1), {
    shell: false, stdio: ['pipe', 'pipe', 'ignore']
  })
  let failed = false
  proc.on('error', () => { failed = true })
  proc.stdin.on('error', () => { failed = true })
  const iterator = lines(proc.stdout)
  return {
    async send(message) {
      check(!failed, 'SPAWN')
      proc.stdin.write(JSON.stringify(message) + '\n')
      if (!message.id) return
      while (true) {
        const line = await iterator.next()
        check(!failed, 'SPAWN')
        check(!line.done, 'EOF')
        const result = read(line.value, message.id)
        if (result) return result
      }
    },
    close() {
      proc.stdin.end()
      proc.stdout.destroy()
      if (proc.pid && proc.exitCode === null) {
        const timer = setTimeout(() => proc.kill('SIGKILL'), 500)
        proc.once('exit', () => clearTimeout(timer))
        proc.kill('SIGTERM')
      }
    }
  }
}

export function http({ url, token, transport, header }) {
  const legacy = transport === 'sse'
  const headers = { Accept: 'application/json, text/event-stream' }
  if (token) headers.Authorization = 'Bearer ' + token
  if (header) {
    check(/^x-[a-z0-9-]+$/i.test(header.name) && !/^x-(forwarded|real-ip|http-method)/i.test(header.name), 'HEADER')
    headers[header.name] = header.value
  }
  const controller = new AbortController()
  let stream, endpoint = url
  async function request(target, method, message, signal = controller.signal) {
    const res = await fetch(target, {
      method, signal, redirect: 'manual',
      headers: method === 'GET' ? { ...headers, Accept: 'text/event-stream' }
        : { ...headers, 'Content-Type': 'application/json' },
      body: message && JSON.stringify(message)
    })
    if (!res.ok) {
      await res.body?.cancel()
      const error = new Failure('HTTP_' + res.status)
      if (res.status === 401 || res.status === 403) {
        const value = res.headers.get('www-authenticate') ?? ''
        error.auth = {
          status: res.status === 401 ? 'AUTHENTICATION_REQUIRED' : 'ACCESS_DENIED',
          scheme: /^Bearer\b/i.test(value) ? 'Bearer' : /^Basic\b/i.test(value) ? 'Basic' : 'unknown',
          resourceMetadataAdvertised: /\bresource_metadata\s*=/i.test(value)
        }
      }
      throw error
    }
    return res
  }
  function mime(res) {
    return res.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  }
  return {
    async send(message) {
      if (legacy && !stream) {
        const res = await request(url, 'GET')
        check(mime(res) === 'text/event-stream', 'MIME')
        stream = events(res.body)
        const event = await next(stream)
        check(event.name === 'endpoint', 'ENDPOINT')
        endpoint = new URL(event.text, url)
        check(endpoint.origin === new URL(url).origin && !endpoint.username && !endpoint.password, 'ENDPOINT')
      }
      const res = await request(endpoint, 'POST', message)
      const init = message.method === 'initialize'
      if (!legacy && init && res.headers.has('mcp-session-id')) {
        const session = res.headers.get('mcp-session-id')
        check(/^[!-~]+$/.test(session), 'SESSION')
        headers['MCP-Session-Id'] = session
      }
      if (legacy || !message.id) {
        await res.body?.cancel()
        check(res.status === 202, 'ACK')
        if (!message.id) return
      }
      let result
      if (!legacy && mime(res) === 'application/json') {
        let text = ''
        for await (const part of chunks(res.body)) text += part
        result = read(text, message.id)
        check(result, 'RPC')
      } else {
        check(legacy || mime(res) === 'text/event-stream', 'MIME')
        const source = stream ?? events(res.body)
        while (!result) {
          const event = await next(source)
          if (event.name === 'message' && event.text) result = read(event.text, message.id)
        }
        if (!legacy) await source.return()
      }
      if (init && !legacy && typeof result.protocolVersion === 'string' && /^[0-9-]{10}$/.test(result.protocolVersion)) headers['MCP-Protocol-Version'] = result.protocolVersion
      return result
    },
    async close() {
      controller.abort()
      if (headers['MCP-Session-Id']) {
        try {
          const res = await request(url, 'DELETE', undefined, AbortSignal.timeout(1000))
          await res.body?.cancel()
        } catch (err) {
          if (err.message !== 'HTTP_405') return 'SESSION_CLOSE'
        }
      }
    }
  }
}
