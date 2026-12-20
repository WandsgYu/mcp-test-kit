import { createInterface } from 'node:readline'

const inputSchema = { type: 'object', properties: { a: { type: 'number' }, b: { type: 'number' } }, required: ['a', 'b'] }
let ready = false
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line)
  if (method === 'notifications/initialized') ready = true
  if (id === undefined) continue
  let result
  if (method === 'initialize') result = {
    protocolVersion: params.protocolVersion, capabilities: { tools: {} },
    serverInfo: { name: 'local-arithmetic', version: '1.0.0' }
  }
  if (ready && method === 'tools/list') result = { tools: [{ name: 'add', inputSchema }] }
  if (ready && method === 'tools/call' && params.name === 'add') {
    const { a, b } = params.arguments
    const valid = Number.isFinite(a) && Number.isFinite(b)
    result = { isError: !valid, content: [{ type: 'text', text: valid ? String(a + b) : 'Two numbers required' }] }
  }
  console.log(JSON.stringify({ jsonrpc: '2.0', id, ...(result ? { result } : { error: { code: -32601, message: 'Unknown method' } }) }))
}
