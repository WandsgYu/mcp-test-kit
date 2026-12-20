import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir, release } from 'node:os'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'

const cli = join(import.meta.dirname, '../pi/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js')
const fixture = join(import.meta.dirname, '../acceptance/server.mjs')
const suite = await readFile(join(import.meta.dirname, '../service/copper.json'))
const cases = JSON.parse(suite)
assert.equal(cases.length, 8)
const digest = data => createHash('sha256').update(data).digest('hex')
const fixtureSha256 = digest(await readFile(fixture))
const casesSha256 = digest(suite)
const faulty = process.argv.includes('--faulty')
const names = cases.map(c => 'mcp__lab__' + c.tool)
const run = promisify(execFile)

function provider(rows) {
  let turn = 0
  const server = createServer(async (req, res) => {
    try {
      assert.equal(req.method, 'POST')
      assert.equal(req.url, '/v1/chat/completions')
      let body = ''
      for await (const chunk of req.setEncoding('utf8')) body += chunk
      const {messages, tools, model} = JSON.parse(body)
      const results = messages.filter(m => m.role === 'tool')
      const i = results.length
      assert.equal(model, 'scripted')
      assert.equal(i, turn++)
      assert.deepEqual(tools.map(t => t.function.name).sort(), [...names].sort())
      if (i) {
        const result = results.at(-1)
        assert.equal(result.tool_call_id, 'call_' + (i - 1))
        const {tool, equals} = cases[i - 1]
        const parsed = JSON.parse(result.content)
        assert.equal(parsed.source, 'Synthetic Copper Exchange')
        assert.equal(parsed.date, '2026-12-20')
        const observed = {}
        for (const [key, expected] of Object.entries(equals)) {
          observed[key] = key.split('.').reduce((object, k) => object[k], parsed)
          if (!Object.is(observed[key],expected)) {
            throw Object.assign(new Error('Unexpected field'), {
              code: 'VALUE_MISMATCH',
              mismatch:{field:tool + '.' + key, expected, actual:observed[key]}
            })
          }
        }
        rows.push({tool, observed})
      }
      const done = i === cases.length
      const delta = done ? {content:'Done'} : {tool_calls:[{
        index:0, type:'function', id:'call_' + i,
        function:{name:names[i], arguments:JSON.stringify(cases[i].args)}
      }]}
      res.writeHead(200, {'Content-Type':'text/event-stream'})
      function send(delta, finish_reason = null) {
        const choices = [{index:0, delta, finish_reason}]
        res.write('data: ' + JSON.stringify({id:'chatcmpl-' + i,object:'chat.completion.chunk',created:1,model,choices}) + '\n\n')
      }
      send({role:'assistant'})
      send(delta)
      send({}, done ? 'stop' : 'tool_calls')
      res.end('data: [DONE]\n\n')
    } catch (e) {
      server.failure ??= e
      res.writeHead(400).end('Unexpected fixture response')
    }
  })
  return server
}

async function check(transport, report) {
  const cwd = await mkdtemp(join(tmpdir(), 'pi-copper-'))
  const agent = join(cwd, '.pi/agent')
  const env = {
    HOME:cwd, USERPROFILE:cwd, TMP:cwd, TEMP:cwd, TMPDIR:cwd,
    PATH:dirname(process.execPath), PI_OFFLINE:'1', PI_CODING_AGENT_DIR:agent
  }
  for (const key of ['SYSTEMROOT','WINDIR','COMSPEC','PATHEXT']) {
    if (process.env[key]) env[key] = process.env[key]
  }
  const pi = async (...args) => {
    const child = run(process.execPath,[cli,...args],{cwd,env,timeout:45000,killSignal:'SIGKILL'})
    child.child.stdin.end()
    return (await child).stdout.trim()
  }
  const rows = []
  const model = provider(rows)
  let server
  try {
    await mkdir(agent, {recursive:true})
    report.stage = 'version'
    const version = await pi('--version')
    assert.equal(version,'1.10.0')
    report.version = version
    report.stage = 'configuration'
    model.listen(0,'127.0.0.1')
    await once(model,'listening')
    const providers = {lab:{
      baseUrl:'http://127.0.0.1:' + model.address().port + '/v1',
      api:'openai-completions', apiKey:'local-only', models:[{id:'scripted'}]
    }}
    const args = faulty ? [fixture, '--faulty'] : [fixture]
    const lab = {exposure:'direct'}
    if (transport === 'http') {
      server = spawn(process.execPath,[...args,'--port','0'],{cwd,env,stdio:['ignore','pipe','inherit']})
      const lines = createInterface({input:server.stdout})
      const [url] = await once(lines,'line',{signal:AbortSignal.timeout(10000)})
      lines.close()
      assert.match(url,/^http:\/\/127\.0\.0\.1:\d+\/mcp$/)
      lab.url = url
    } else {
      lab.command = process.execPath
      lab.args = args
    }
    await writeFile(join(agent,'mcp.json'),JSON.stringify({mcpServers:{lab}}))
    await writeFile(join(agent,'models.json'),JSON.stringify({providers}))
    report.stage = 'scripted-provider'
    const output = await pi('--provider','lab','--model','scripted','--mode','json','--no-session',
      '--tools','mcp__lab__*','Read synthetic copper data.')
    if (model.failure) throw model.failure
    report.stage = 'client-events'
    const events = output.split('\n').map(line => JSON.parse(line))
    assert.equal(rows.length,cases.length)
    const actions = events.filter(e=>['tool_execution_start','tool_execution_end'].includes(e.type))
    assert.equal(actions.length, cases.length * 2)
    report.calls = rows.map((row,i)=>{
      const [start,end] = actions.slice(i*2,i*2+2)
      assert.equal(start.type,'tool_execution_start')
      assert.equal(end.type,'tool_execution_end')
      assert.equal(start.toolCallId,'call_' + i)
      assert.equal(end.toolCallId,start.toolCallId)
      assert.equal(start.toolName,names[i])
      assert.equal(end.toolName,start.toolName)
      assert.deepEqual(start.args,cases[i].args)
      assert.equal(end.isError,false)
      const content = JSON.parse(end.result.content[0].text)
      for (const [key,value] of Object.entries(row.observed)) {
        assert.deepEqual(key.split('.').reduce((object,k)=>object[k],content),value)
      }
      return {...row, args:start.args, toolCallId:start.toolCallId, isError:end.isError, durationMs:end.durationMs}
    })
    const final = events.filter(e=>e.type==='message_end').at(-1).message
    assert.equal(final.role,'assistant')
    assert.equal(final.content[0].text,'Done')
    assert.equal(events.at(-1).type,'agent_settled')
    report.terminal = events.at(-1).type
    report.stage = 'cleanup'
  } catch (err) {
    throw model.failure ?? err
  } finally {
    model.closeAllConnections()
    model.close()
    if (server && server.exitCode===null && server.signalCode===null) {
      const exited = once(server,'close')
      server.kill()
      await exited
    }
    await rm(cwd,{recursive:true,force:true,maxRetries:5})
  }
}
for (const transport of ['stdio','http']) {
  const report = {
    timestamp:new Date().toISOString(), client:'pi', os:process.platform,
    release:release(), arch:process.arch, node:process.version, transport,
    driver:'scripted-loopback', exposure:'direct', faulty, fixtureSha256, casesSha256, stage:'setup'
  }
  try {
    await check(transport, report)
    assert(!faulty, 'fault unexpectedly passed')
    report.stage = 'complete'
    report.status = 'PASS'
  } catch (err) {
    report.status = 'FAIL'
    report.error = err.code ?? err.name
    if (err.mismatch) report.mismatch = err.mismatch
    process.exitCode = 1
  }
  console.log(JSON.stringify(report))
}
