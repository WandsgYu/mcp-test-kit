// Deterministic, loopback-only MCP reference target for compatibility tests.
import { createInterface } from 'node:readline'
import { createServer } from 'node:http'
import { appendFileSync } from 'node:fs'

const [mode = 'stdio', trace] = process.argv.slice(2)
const tool = {
  name: 'sum', description: 'Add two small integers.',
  inputSchema: {
    type: 'object', properties: { a: {type:'integer'}, b: {type:'integer'} },
    required: ['a','b'], additionalProperties: false
  }, annotations: { readOnlyHint: true }
}
function respond({ id, method, params }) {
  const ok = result => ({jsonrpc:'2.0', id, result})
  const error = (code,message) => ({jsonrpc:'2.0', id, error:{code,message}})
  const versions = ['2025-11-25','2025-06-18','2025-03-26','2024-11-05']
  const protocolVersion = versions.includes(params?.protocolVersion) ? params.protocolVersion : versions[0]
  if (trace) appendFileSync(trace, JSON.stringify({
    method, ...(method === 'tools/call' ? {aType:typeof params.arguments.a} : {}), ...(method === 'initialize' ? {protocolVersion, client:params.clientInfo.name} : {})
  })+'\n')
  if (id === undefined) return
  switch (method) {
    case 'initialize': return ok({protocolVersion, capabilities:{tools:{}}, serverInfo:{name:'mcp-lab',version:'1.0.0'}})
    case 'ping': return ok({})
    case 'tools/list': return ok({tools:[tool]})
    case 'tools/call': {
      if (params?.name !== tool.name) return error(-32602,'Unknown tool')
      const {a,b} = params.arguments ?? {}
      if (![a,b,a+b].every(Number.isSafeInteger) || Object.keys(params.arguments).length !== 2)
        return ok({isError:true,content:[{type:'text',text:'Expected two small integers'}]})
      return ok({content:[{type:'text',text:String(a+b)}]})
    }
    default: return error(-32601,'Unknown method')
  }
}
if (mode === 'stdio') {
  for await (const line of createInterface({input:process.stdin})) {
    const reply = respond(JSON.parse(line))
    if (reply) console.log(JSON.stringify(reply))
  }
} else if (mode === 'http') {
  const server = createServer(async (req,res) => {
    if (req.headers.origin || req.headers.host !== '127.0.0.1:'+server.address().port)
      return res.writeHead(403).end()
    if (req.url !== '/mcp') return res.writeHead(404).end()
    if (req.method !== 'POST') return res.writeHead(405,{Allow:'POST'}).end()
    try {
      let data=''
      for await (const chunk of req.setEncoding('utf8')) {
        data+=chunk
        if (data.length>65536) return res.writeHead(413).end()
      }
      const reply=respond(JSON.parse(data))
      if (!reply) return res.writeHead(202).end()
      res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(reply))
    } catch { res.writeHead(400).end() }
  })
  server.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port+'/mcp'))
} else throw Error('Expected stdio or http')
