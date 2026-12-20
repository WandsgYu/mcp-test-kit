#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { writeFile } from 'node:fs/promises'
import { probe, markdown } from './probe.mjs'

const usage = `MCP Server Test
  node cli.mjs [options] https://example.org/mcp
  node cli.mjs [options] -- node server.mjs
  node cli.mjs --demo
  --transport http|sse   Streamable HTTP (default) or legacy SSE
  --token-env NAME       Read bearer token from environment
  --timeout MS           Per step (default 10000, max 120000)
  --call NAME            Execute once, including possible side effects
  --args JSON            Tool arguments object
  --args-env NAME        Read JSON arguments from environment
  --contains TEXT        Require substring in a text block
  --json                 Print JSON instead of Markdown
  --out PREFIX           Create PREFIX.md and PREFIX.json without overwriting`
function requireArg(condition) {
  if (!condition) throw new Error()
}
function parse(argv) {
  const index = argv.indexOf('--')
  const values = ['transport','token-env','timeout','call','args','args-env','contains','out']
  const { values: v, positionals } = parseArgs({
    args: index < 0 ? argv : argv.slice(0, index), allowPositionals: true,
    options: {
      ...Object.fromEntries(values.map(k => [k, { type: 'string' }])),
      demo: { type: 'boolean' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }
    }
  })
  if (v.help) return v
  const timeout = Number(v.timeout ?? '10000')
  requireArg(Number.isInteger(timeout) && timeout > 0 && timeout <= 120000)
  requireArg(values.every(k => v[k] !== ''))
  requireArg(!(v.args && v['args-env']))
  requireArg(v.call || !(v.contains || v.args || v['args-env']))
  const args = JSON.parse(v['args-env'] ? process.env[v['args-env']] : v.args ?? '{}')
  requireArg(args && typeof args === 'object' && !Array.isArray(args))
  const o = { timeout, args, call: v.call, contains: v.contains, out: v.out, json: v.json }
  if (v.demo || index >= 0) {
    requireArg(!v.transport && !v['token-env'] && !positionals.length)
    if (v.demo) {
      requireArg(index < 0 && !v.call)
      return { ...o, command: [process.execPath, fileURLToPath(new URL('./demo.mjs', import.meta.url))],
        call: 'add', args: { a: 2, b: 3 }, contains: '5' }
    }
    requireArg(argv[index + 1])
    return { ...o, command: argv.slice(index + 1) }
  }
  requireArg(positionals.length === 1 && [undefined,'http','sse'].includes(v.transport))
  const url = new URL(positionals[0])
  requireArg(['https:', 'http:'].includes(url.protocol) && !url.username && !url.password && !url.hash)
  const token = v['token-env'] && process.env[v['token-env']]
  if (v['token-env']) {
    requireArg(token && /^[!-~]+$/.test(token))
    requireArg(url.protocol === 'https:' || ['127.0.0.1','[::1]','localhost'].includes(url.hostname))
  }
  return { ...o, transport: v.transport, url, token }
}

async function main() {
  let opts
  try { opts = parse(process.argv.slice(2)) } catch {
    console.error('Invalid arguments or missing environment variable.\n' + usage)
    return 2
  }
  if (opts.help) { console.log(usage); return 0 }
  const result = await probe(opts)
  const md = markdown(result), json = JSON.stringify(result, null, 2) + '\n'
  process.stdout.write(opts.json ? json : md)
  if (opts.out) {
    for (const [ext, data] of [['json', json], ['md', md]]) {
      try { await writeFile(opts.out + '.' + ext, data, { mode: 0o600, flag: 'wx' }) }
      catch { console.error('Cannot create .' + ext + ' report. Choose a new prefix in a writable directory.'); return 2 }
    }
  }
  return result.ok ? 0 : 1
}
process.exitCode = await main().catch(() => { console.error('Probe failed unexpectedly.'); return 1 })
