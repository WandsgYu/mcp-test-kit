import { redact } from '../engine/inspect.mjs'
import { bindCatalog, mismatch } from './binding.mjs'
import { randomUUID } from 'node:crypto'
import { check, Failure, http } from '../engine/transport.mjs'
import { fingerprint, versions } from '../engine/probe.mjs'
import { baseline, validate, evaluate, object } from './plan.mjs'

const codeOf = error => error instanceof Failure ? error.message : 'CONNECTION'

function judge(response,c) {
  check(Array.isArray(response?.content) && response.content.every(block => typeof block?.type === 'string'
    && (block.type !== 'text' || typeof block.text === 'string')),'CONTENT')
  check(response.isError === undefined || typeof response.isError === 'boolean','CONTENT')
  if (c.toolError && response.isError === true) return { status:'PASS', code:'EXPECTED_TOOL_ERROR' }
  check(!response.isError,'TOOL_ERROR')
  check(c.expect,'EXPECTED_ERROR_ABSENT')
  let data = response.structuredContent
  let source = 'structuredContent'
  if (data === undefined) {
    const blocks = response.content.filter(x => x.type === 'text')
    check(blocks.length === 1,'AMBIGUOUS_TEXT')
    source = 'content.text'
    try { data = JSON.parse(blocks[0].text) } catch { data = blocks[0].text }
  } else check(object(data),'CONTENT')
  const assertions = c.expect.map((rule,i) => evaluate(data,rule,i))
  const ok = assertions.every(rule => rule.ok)
  return { status:ok ? 'PASS' : 'FAIL', code:ok ? 'OK' : 'ASSERTION', source, assertions }
}

export async function run(plan,{ token, previous } = {}) {
  const planHash = validate(plan)
  if (previous) baseline(previous,plan)
  const start = performance.now()
  const report = { format:'mcp-business/1', runId:randomUUID(), planHash,
    startedAt:new Date().toISOString(), transport:'Streamable HTTP', auth:token ? 'Bearer' : 'none',
    timeoutMs:plan.timeoutMs, budgetMs:plan.budgetMs, steps:[], results:[], warnings:[], complete:false, ok:false }
  const bound = plan.version === 2
  if (bound) report.preflight = []
  const secrets = token ? [token] : []
  let client, seq = 0
  async function send(method,params,caseId) {
    const begun = performance.now()
    const remaining = plan.budgetMs - (begun-start)
    check(remaining >= 1,'BUDGET')
    const ms = Math.min(remaining,plan.timeoutMs)
    const id = method === 'notifications/initialized' ? undefined : ++seq
    const step = { method, id, caseId, at:new Date().toISOString() }
    report.steps.push(step)
    let timer
    try {
      const result = await Promise.race([
        client.send({ jsonrpc:'2.0',id,method,params }),
        new Promise((_,reject) => {
          timer = setTimeout(() => reject(new Failure(ms < plan.timeoutMs ? 'BUDGET' : 'TIMEOUT')),ms)
        })
      ])
      step.code = 'OK'
      return result
    } catch (error) {
      step.code = codeOf(error)
      throw error
    } finally {
      clearTimeout(timer)
      step.ms = Math.round((performance.now()-begun)*100)/100
    }
  }
  async function close() {
    if (client) {
      const warning = await client.close()
      if (warning) report.warnings.push(warning)
      client = undefined
    }
  }
  async function discover() {
    client = http({ url:plan.endpoint, token })
    const init = await send('initialize',{ protocolVersion:plan.binding?.protocol??versions[0], capabilities:{}, clientInfo:{ name:'mcp-business',version:'1.0.0' } })
    check(versions.includes(init.protocolVersion),'VERSION')
    check(typeof init.serverInfo?.name === 'string' && typeof init.serverInfo.version === 'string','INIT')
    check(object(init.capabilities?.tools),'CAPABILITY')
    report.protocol = init.protocolVersion
    await send('notifications/initialized')
    const catalog = new Map(), cursors = new Set()
    const hashes = []
    let cursor
    do {
      const page = await send('tools/list',cursor === undefined ? {} : { cursor })
      check(Array.isArray(page.tools),'LIST')
      for (const tool of page.tools) {
        check(typeof tool?.name === 'string' && tool.name && tool.inputSchema?.type === 'object','LIST')
        check(!catalog.has(tool.name),'DUPLICATE')
        check(catalog.size < 10000,'SIZE')
        const hash = bound ? fingerprint(redact(tool,secrets)) : null
        if (bound) hashes.push([tool.name,hash])
        if (plan.allowedTools.includes(tool.name)) {
          const denied = tool.annotations?.readOnlyHint === false || tool.annotations?.destructiveHint === true
          catalog.set(tool.name,{ denied, hash:hash ?? fingerprint(tool) })
        } else catalog.set(tool.name,null)
      }
      cursor = page.nextCursor
      if (cursor !== undefined) {
        check(typeof cursor === 'string' && !cursors.has(cursor) && cursors.size < 99,'CURSOR')
        cursors.add(cursor)
      }
    } while (cursor !== undefined)
    if (bound) {
      const observed = bindCatalog(init.protocolVersion,redact(init.serverInfo,secrets),hashes)
      const error = mismatch(plan.binding,observed)
      const evidence = { afterStep:report.steps.length-1, tools:hashes.length,
        expectedHash:fingerprint(plan.binding), observedHash:fingerprint(observed), code:error ?? 'OK' }
      report.preflight.push(evidence)
      report.steps.at(-1).preflight = evidence
      check(!error,error)
    }
    return catalog
  }
  let catalog
  try {
    catalog = await discover()
    for (const c of plan.cases) {
      if (!client) catalog = await discover()
      const contract = catalog.get(c.tool)
      const row = { id:c.id, tool:c.tool, definitionHash:contract?.hash, status:'BLOCKED', ms:0 }
      report.results.push(row)
      if (!contract || contract.denied) {
        row.code = !contract ? 'MISSING' : 'READ_ONLY_CONFLICT'
        continue
      }
      const index = report.steps.length
      try {
        const result = await send('tools/call',{ name:c.tool, arguments:c.args },c.id)
        Object.assign(row,judge(result,c))
      } catch (e) {
        row.code = codeOf(e)
        row.status = 'FAIL'
        if (Number.isSafeInteger(c.rpcError) && row.code === 'RPC_' + c.rpcError) {
          row.status = 'PASS'
        } else if (row.code === 'TIMEOUT') {
          await close()
        } else if (!row.code.startsWith('RPC_') && !['TOOL_ERROR','EXPECTED_ERROR_ABSENT','CONTENT','AMBIGUOUS_TEXT'].includes(row.code)) {
          row.status = 'ERROR'
          throw e
        }
      } finally {
        row.step = index
        row.ms = report.steps[index]?.ms ?? 0
      }
    }
  } catch (e) {
    report.error = codeOf(e)
    for (const c of plan.cases.slice(report.results.length)) {
      report.results.push({ id:c.id, tool:c.tool, status:'BLOCKED', code:report.error, ms:0 })
    }
  } finally {
    await close()
  }
  report.durationMs = Math.round(performance.now()-start)
  report.complete = !report.error && report.results.every(x => ['PASS','FAIL'].includes(x.status))
  report.ok = report.complete && report.results.every(x => x.status === 'PASS')
  report.counts = Object.fromEntries(['PASS','FAIL','BLOCKED','ERROR'].map(k => [k,report.results.filter(r => r.status === k).length]))
  report.calls = report.steps.filter(s => s.method === 'tools/call').length
  if (previous) {
    report.baseline = previous.runId
    for (const [i,row] of report.results.entries()) {
      const old = previous.results[i]
      row.change = !['PASS','FAIL'].includes(row.status) ? 'NOT_COMPARED' : old.status === row.status ? 'UNCHANGED'
        : row.status === 'PASS' ? 'RECOVERED' : 'REGRESSION'
      if (row.change !== 'NOT_COMPARED') {
        row.deltaMs = +(row.ms - old.ms).toFixed(2)
        row.definitionChanged = row.definitionHash !== old.definitionHash
      }
    }
  }
  return report
}
