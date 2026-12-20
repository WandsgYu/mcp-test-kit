import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { assertions, analyze, schemaOk } from './checks.mjs'

export const digest = raw => createHash('sha256').update(raw).digest('hex')
const now = () => new Date().toISOString()
const server = new URL('./server.mjs', import.meta.url)
const timeout = 650

export async function execute(root, faulty = false) {
  const run = { id: randomUUID(), started: now(), mode: faulty ? 'faulty' : 'normal', timeout, harness: 'direct-stdio' }
  const directory = join(root, run.id)
  await mkdir(directory, { mode: 0o700 })
  const events = []
  function log(type, data = {}) {
    const event = { run_id: run.id, event_id: 'evt-' + (events.length+1), timestamp: now(), type, ...data }
    events.push(event)
    return event.event_id
  }
  log('run_started')
  const environment = { os:process.platform, architecture:process.arch, node:process.version }
  log('environment', environment)
  const cases = JSON.parse(await readFile(new URL('./cases.json',import.meta.url)))
  if (cases.length > 30 || new Set(cases.map(c => c.id)).size !== cases.length) throw Error('Invalid case count or repeated case ID')
  run.caseHash = digest(JSON.stringify(cases))
  run.serverHash = digest(await readFile(server))
  const proc = spawn(process.execPath, [fileURLToPath(server), ...(faulty ? ['--faulty'] : [])], { env: {}, stdio:['pipe','pipe','ignore'] })
  const exit = once(proc, 'exit')
  const lines = createInterface({ input:proc.stdout })[Symbol.asyncIterator]()
  const protocol = [], executions = [], tools = []
  let seq = 0, init
  function check(id, name, pass, ref) {
    protocol.push({ id, name, status:pass === null ? 'NOT_RUN' : pass ? 'PASS' : 'FAIL', evidence:ref })
  }
  async function call(method, params, case_id) {
    const request = { jsonrpc:'2.0', id:++seq, method, params }
    const ref = log('request',{ case_id, request })
    const start = performance.now()
    proc.stdin.write(JSON.stringify(request)+'\n')
    let timer, response, error
    try {
      const line = await Promise.race([lines.next(), new Promise(resolve => {
        timer = setTimeout(() => resolve(null), case_id ? timeout : 3000)
      })])
      if (!line) error = 'TIMEOUT'
      else if (line.done) error = 'EOF'
      else response = JSON.parse(line.value)
    } finally { clearTimeout(timer) }
    const ms = Math.round((performance.now()-start)*100)/100
    const end = log(error ? 'error' : 'response',{ case_id, response, error, ms })
    return { request, response, ms, error, refs:[ref,end] }
  }
  try {
    await once(proc,'spawn')
    log('connected')
    const handshake = await call('initialize',{ protocolVersion:'2025-11-25', capabilities:{}, clientInfo:{ name:'acceptance', version:'1.0.0' } })
    init = handshake.response?.result
    check('P001','初始化响应与请求对应',!!init && handshake.response.id === handshake.request.id, handshake.refs)
    check('P002','协商 2025-11-25',init?.protocolVersion === '2025-11-25',handshake.refs)
    check('P003','服务信息',!!init?.serverInfo?.version && !!init.serverInfo.name,handshake.refs)
    check('P004','工具能力声明',!!init?.capabilities?.tools,handshake.refs)
    if (!init) throw Error('Fixture initialization failed')
    const request = { jsonrpc:'2.0', method:'notifications/initialized' }
    proc.stdin.write(JSON.stringify(request)+'\n')
    log('initialized',{ request })
    let cursor
    const refs = []
    do {
      const page = await call('tools/list', cursor ? { cursor } : {})
      refs.push(...page.refs)
      const list = page.response?.result
      if (!Array.isArray(list?.tools)) throw Error('Invalid fixture catalog')
      tools.push(...list.tools)
      cursor = list.nextCursor
    } while (cursor && refs.length < 20)
    log('discovered',{ count:tools.length })
    check('P005','声明与发现一致',!!init.capabilities.tools && !!tools.length,refs)
    check('P006','工具目录可读取',!!tools.length,refs)
    check('P007','名称符合推荐格式',tools.every(t => /^[a-zA-Z0-9_.-]{1,128}$/.test(t.name)),refs)
    check('P008','名称唯一',new Set(tools.map(t => t.name)).size === tools.length,refs)
    check('P009','输入 Schema 子集',tools.every(t => schemaOk(t.inputSchema)),refs)
    check('P010','输出 Schema 子集',tools.every(t => !t.outputSchema || schemaOk(t.outputSchema)),refs)
    check('P012','两页八项目录',!cursor && refs.length === 4 && tools.length === 8,refs)
    // Exercise the latency case last so its deadline cannot consume the next reply.
    for (const c of cases.toSorted((a,b) => Number(a.id === 'C04')-Number(b.id === 'C04'))) {
      const tool = tools.find(t => t.name === c.tool)
      if (!tool) throw Error('Missing demo tool ' + c.tool)
      log('case_started',{ case_id:c.id })
      const result = await call('tools/call',{ name:c.tool, arguments:c.args },c.id)
      const checks = assertions(c,result.request,result.response,tool.outputSchema,result.ms,timeout)
      const status = result.error === 'EOF' ? 'ERROR' : !result.error && checks.every(x => x.ok) ? 'PASS' : 'FAIL'
      const evidence = log('assertions',{ case_id:c.id, checks })
      executions.push({ id:c.id, tool:c.tool, status, ms:result.ms, error:result.error, response:result.response, checks, refs:[...result.refs,evidence] })
      log('case_finished',{ case_id:c.id, status })
      if (result.error && executions.length < cases.length) throw Error('Session interrupted before final case')
    }
    const successResponses = executions.filter(x => !x.error && x.checks.find(v => v.type === 'no_tool_error')?.ok)
    check('P011','成功结果符合声明结构',successResponses.length ? successResponses.every(x => x.checks.filter(v => ['json_schema_valid','response_not_empty'].includes(v.type)).every(v => v.ok)) : null,successResponses.flatMap(x => x.refs))
    const invalid = executions.find(x => x.id === 'C10')
    check('P013','越界参数返回 -32602',invalid.status === 'PASS',invalid.refs)
    const late = executions.find(x => x.error === 'TIMEOUT')
    check('P014','记录超时事件',late ? late.ms >= timeout - 2 : null,late?.refs ?? [])
  } finally {
    proc.stdin.end()
    const kill = setTimeout(() => proc.kill('SIGKILL'),2500)
    const [code,signal] = await exit
    clearTimeout(kill)
    const ref = log('closed',{ code, signal })
    check('P015','子进程正常退出',code === 0,[ref])
    run.finished = now()
    log('run_finished',{ completed:executions.length })
    const raw = events.map(x => JSON.stringify(x)).join('\n')+'\n'
    run.eventsHash = digest(raw)
    const record = { run, environment, init, tools, cases, executions, protocol, analysis:analyze(tools) }
    const json = JSON.stringify(record,null,2)+'\n'
    for (const [name, content] of Object.entries({ 'events.jsonl':raw,'record.json':json,'record.sha256':digest(json) })) {
      await writeFile(join(directory,name),content,{ mode:0o600, flag:'wx' })
    }
  }
  return directory
}
