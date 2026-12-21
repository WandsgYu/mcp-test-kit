import { createServer } from 'node:http'
import { createInterface } from 'node:readline'
import { setTimeout as sleep } from 'node:timers/promises'

const faulty = process.argv.includes('--faulty')
const date = '2026-12-20'
const source = 'Synthetic Copper Exchange'
const catalog = [
  { id: 'price', label: '铜现货价格', unit: '元/吨', value: 72150 },
  { id: 'inventory', label: '铜库存', unit: '吨', value: 860 },
  { id: 'shipment', label: '铜发运量', unit: '吨', value: 95 },
  { id: 'arrival', label: '铜到货量', unit: '吨', value: 120 }
]
const object = properties => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false })
const string = { type: 'string' }
const number = { type: 'number' }
const array = items => ({ type: 'array', items })
const fields = { id: string, label: string, unit: string }
const point = { ...fields, value: number }
const registry = new Map()
function tool(name, description, args, output, execute) {
  const definition = {
    name, description, inputSchema: object(args),
    outputSchema: object({ date: string, source: string, ...output }),
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
  }
  registry.set(name, { definition, execute })
}
for (const row of catalog) {
  tool('get_' + row.id, '查询合成市场最新' + row.label + '，返回日期、来源、数值和单位（' + row.unit + '）。', {}, point, async () => {
    if (!faulty) return row
    switch (row.id) {
      case 'price': return { ...row, unit: '元/千克' }
      case 'inventory': return { ...row, value: String(row.value) }
      case 'shipment': throw new Error('Shipment snapshot unavailable')
      case 'arrival': await sleep(1800); return row
    }
  })
}
tool('search_indicator', '按中文名称或英文标识搜索合成铜市场指标，返回匹配条目及其最新读数。',
  { query: { type: 'string', minLength: 1, description: '中文关键词或英文指标 ID' } },
  { matches: array(object(point)) },
  ({ query }) => ({ matches: catalog.filter(row => row.label.includes(query) || row.id.includes(query)) }))
tool('get_indicator_metadata', faulty ? '查数据' : '根据标识读取合成铜市场指标名称、计量单位和数据来源。',
  { id: { type: 'string', enum: catalog.map(row => row.id), description: 'search_indicator 返回的指标 ID' } },
  fields, ({ id }) => {
    const { label, unit } = catalog.find(row => row.id === id)
    return { id, label, unit }
  })
tool('compare_indicators', '计算合成铜市场最新净入库量，返回当日到货减发运的差值及单位。', {},
  { net: number, unit: string }, () => ({ net: catalog[3].value - catalog[2].value, unit: '吨' }))
tool('get_indicator_history', '查询合成铜现货近 1 至 7 日的价格，返回按日期升序排列的每日价格和单位。',
  { days: { type: 'integer', minimum: 1, maximum: 7, description: '包含最新一天的日历天数' } },
  { prices: array(object({ date: string, value: number })), unit: string },
  ({ days }) => {
    const prices = Array.from({ length: days }, (_, i) => {
      const offset = days - i - 1
      return { date: '2026-12-' + (20 - offset), value: 72150 - offset * 75 }
    })
    if (faulty) prices.shift()
    return { prices, unit: '元/吨' }
  })

function valid(args, schema) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return false
  if (Object.keys(args).length !== schema.required.length) return false
  return schema.required.every(key => {
    if (!Object.hasOwn(args, key)) return false
    const rule = schema.properties[key], v = args[key]
    if (rule.type === 'integer') return Number.isInteger(v) && v >= rule.minimum && v <= rule.maximum
    return typeof v === 'string' && v.length >= (rule.minLength ?? 0) && (!rule.enum || rule.enum.includes(v))
  })
}
async function reply(msg) {
  const { id, method, params } = msg ?? {}
  const result = result => ({ jsonrpc: '2.0', id, result })
  const error = (code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } })
  if (msg?.jsonrpc !== '2.0' || typeof method !== 'string') return error(-32600, 'Invalid Request')
  if (id === undefined) return
  if (method === 'initialize') return result({
    protocolVersion: ['2025-11-25','2025-06-18'].includes(params?.protocolVersion) ? params.protocolVersion : '2025-11-25',
    serverInfo: { name: 'copper-demo', version: faulty ? '1.0.0-faulty' : '1.0.0' },
    capabilities: { tools: {} }
  })
  if (method === 'ping') return result({})
  if (method === 'tools/list') {
    const start = params?.cursor === undefined ? 0 : params.cursor === 'second' ? 4 : -1
    if (start === -1) return error(-32602, 'Invalid cursor')
    const tools = [...registry.values()].slice(start, start + 4).map(x => x.definition)
    return result(start ? { tools } : { tools, nextCursor: 'second' })
  }
  if (method !== 'tools/call') return error(-32601, 'Method not found')
  const item = registry.get(params?.name)
  if (!item || !valid(params.arguments ?? {}, item.definition.inputSchema)) return error(-32602, 'Invalid tool or arguments')
  try {
    const structuredContent = { date, source, ...await item.execute(params.arguments) }
    // Test-only mismatch for clients that rely on the text representation.
    const textValue = process.argv.includes('--text-drift') && params.name === 'get_inventory'
      ? { ...structuredContent, value: String(structuredContent.value) } : structuredContent
    const objectValue = process.argv.includes('--structured-drift') && params.name === 'get_inventory'
      ? { ...structuredContent, value: String(structuredContent.value) } : structuredContent
    return result({ structuredContent:objectValue, content: [{ type: 'text', text: JSON.stringify(textValue) }] })
  } catch (e) {
    return result({ isError: true, content: [{ type: 'text', text: e.message }] })
  }
}
async function dispatch(raw) {
  let msg
  try { msg = JSON.parse(raw) }
  catch { return { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } } }
  return reply(msg)
}
const portIndex = process.argv.indexOf('--port')
if (portIndex > 0) {
  const server = createServer(async (req, res) => {
    if (req.url !== '/mcp') return res.writeHead(404).end()
    if (req.headers.origin && !['https://mcpservertest.com','https://www.mcpservertest.com'].includes(req.headers.origin)) return res.writeHead(403).end()
    if (req.headers.origin) {
      res.setHeader('Access-Control-Allow-Origin', req.headers.origin)
      res.setHeader('Access-Control-Allow-Headers', 'content-type,mcp-protocol-version')
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
    }
    if (req.method === 'OPTIONS') return res.writeHead(204).end()
    if (req.method !== 'POST') return res.writeHead(405).end()
    let text = ''
    req.setEncoding('utf8')
    for await (const part of req) {
      text += part
      if (text.length > 65536) return res.writeHead(413).end()
    }
    const response = await dispatch(text)
    if (!response) return res.writeHead(202).end()
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(response))
  })
  server.listen(Number(process.argv[portIndex + 1]), '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port + '/mcp'))
} else {
  for await (const line of createInterface({ input: process.stdin })) {
    const msg = await dispatch(line)
    if (msg) console.log(JSON.stringify(msg))
  }
}
