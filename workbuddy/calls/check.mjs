import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { copyFile, mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { release, tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'

const mac = process.platform === 'darwin'
if (!mac) {
  assert(['linux','win32'].includes(process.platform))
  assert.equal(process.env.GITHUB_ACTIONS, 'true')
  assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
  assert.equal(process.env.GITHUB_EVENT_NAME, 'workflow_dispatch')
  assert.equal(process.env.WB_PUBLIC_CI, 'true')
}
const run = promisify(execFile)
const source = await readFile(join(import.meta.dirname,'../../acceptance/server.mjs'),'utf8')
const suite = await readFile(join(import.meta.dirname,'../../service/copper.json'))
const cases = JSON.parse(suite)
assert.equal(cases.length,8)
const digest = data => createHash('sha256').update(data).digest('hex')
const profile = `(version 1)
(allow default)
(deny file-read* file-write* (subpath "/Users"))
(deny network*)
(allow network-bind network-inbound (local ip "localhost:*"))
(allow network-outbound (remote ip "localhost:*"))
(deny mach-lookup (global-name "com.apple.securityd"))`

// Both variants log the same synthetic messages. Change only the page size for the control.
function instrument(merged, swapped) {
  let code = "import {appendFileSync} from 'node:fs'\n" + source
  const hook = 'const { id, method, params } = msg ?? {}'
  assert(code.includes(hook))
  code = code.replace(hook, hook + `
  if (['initialize','tools/list','tools/call'].includes(method)) {
    const event = {method, protocol:params?.protocolVersion, cursor:params?.cursor, name:params?.name, args:params?.arguments}
    appendFileSync(process.argv[2], JSON.stringify(event) + '\\n')
  }`)
  if (swapped) {
    const start = "const start = params?.cursor === undefined ? 0 : params.cursor === 'second' ? 4 : -1"
    assert(code.includes(start))
    code = code.replace(start, start.replace('? 0 :', '? 4 :').replace('? 4 : -1', '? 0 : -1'))
      .replace("return result(start ? { tools }", "return result(start === 0 ? { tools }")
  }
  if (merged) {
    assert(code.includes("return result(start ? { tools } : { tools, nextCursor: 'second' })"))
    code = code.replace('slice(start, start + 4)','slice(start, start + 8)')
      .replace("return result(start ? { tools } : { tools, nextCursor: 'second' })","return result({ tools })")
  }
  return code
}

function localModel(report) {
  let turn = 0
  const provider = createServer(async (req,res)=>{
    try {
      assert.equal(req.method,'POST')
      assert.equal(req.url,'/v1/chat/completions')
      let raw=''
      for await (const chunk of req.setEncoding('utf8')) raw+=chunk
      const {messages,model,tools} = JSON.parse(raw)
      assert.equal(model,'lab-local')
      const visible = tools.map(t=>t.function.name).filter(n=>n.startsWith('mcp__lab__')).sort()
      const results = messages.filter(m=>m.role==='tool')
      assert.equal(results.length,turn++)
      if (!results.length) {
        report.declared = visible
        assert(visible.length > 0)
      }
      assert.deepEqual(visible,report.declared)
      const plan = cases.filter(c=>visible.includes('mcp__lab__'+c.tool))
      const i = results.length
      if (i) {
        const {tool,equals} = plan[i-1]
        const result = results.at(-1)
        assert.equal(result.tool_call_id,'call_'+(i-1))
        const data = JSON.parse(JSON.parse(result.content)[0].text)
        assert.equal(data.source,'Synthetic Copper Exchange')
        const observed={}
        for (const [key,expected] of Object.entries(equals)) {
          observed[key] = key.split('.').reduce((o,k)=>o[k],data)
          assert.deepEqual(observed[key],expected)
        }
        report.calls.push({tool,observed})
      }
      const done = i === plan.length
      const delta = done ? {content:'Done'} : {tool_calls:[{
        index:0,id:'call_'+i,type:'function',
        function:{name:'mcp__lab__'+plan[i].tool,arguments:JSON.stringify(plan[i].args)}
      }]}
      res.writeHead(200,{'Content-Type':'text/event-stream'})
      function send(delta,finish_reason=null) {
        const choices = [{index:0,delta,finish_reason}]
        res.write('data: '+JSON.stringify({id:'chatcmpl-'+i,created:1,model,object:'chat.completion.chunk',choices})+'\n\n')
      }
      send({role:'assistant'})
      send(delta)
      send({},done ? 'stop' : 'tool_calls')
      res.end('data: [DONE]\n\n')
    } catch (err) {
      provider.failure ??= err
      res.writeHead(400).end('Synthetic check failed')
    }
  })
  return provider
}

async function check(root,report) {
  const home = await mkdtemp(join(root,'home-'))
  const cwd = join(home,'project')
  const config = join(home,'.codebuddy')
  const fixture = join(home,'server.mjs')
  const trace = join(home,'trace.jsonl')
  const env = {
    HOME:home, USERPROFILE:home, TMPDIR:home, TEMP:home, TMP:home,
    CODEBUDDY_CONFIG_DIR:config,DISABLE_AUTOUPDATER:'1',DISABLE_TELEMETRY:'1',
    CODEBUDDY_CODE_ISOLATE_CUSTOM_MODEL_SUBAGENTS:'1'
  }
  const dirs = [dirname(process.execPath)]
  if (process.platform === 'win32') {
    for (const key of ['SYSTEMROOT','WINDIR','COMSPEC','PATHEXT']) env[key] = process.env[key]
    dirs.push(join(env.SYSTEMROOT,'System32'))
    env.APPDATA = env.LOCALAPPDATA = home
  } else {
    dirs.push('/usr/bin','/bin')
  }
  env.PATH = dirs.join(delimiter)
  const executable = mac
    ? ['/usr/bin/sandbox-exec','-p',profile,process.execPath,join(root,'node_modules/.bin/codebuddy')]
    : [process.execPath,join(import.meta.dirname,'../node_modules/@tencent-ai/codebuddy-code/bin/codebuddy')]
  async function cb(...args) {
    const cmd = run(executable[0],[...executable.slice(1),...args],
      {cwd,env,timeout:45000,killSignal:'SIGKILL'})
    cmd.child.stdin.end()
    return (await cmd).stdout.trim()
  }
  const provider = localModel(report)
  let server
  try {
    await mkdir(cwd)
    await mkdir(config)
    const variant = instrument(report.pageSize===8,report.swapped)
    await writeFile(fixture,variant)
    report.fixtureSha256 = digest(variant)
    report.stage = 'version'
    assert.equal(await cb('--version'),'2.191.3')
    report.version = '2.191.3'
    report.stage = 'fixture'
    provider.listen(0,'127.0.0.1')
    await once(provider,'listening')
    const models = [{id:'lab-local',name:'Local fixture',
      url:'http://127.0.0.1:'+provider.address().port+'/v1/chat/completions',
      apiKey:'local-only',supportsToolCall:true}]
    await writeFile(join(config,'models.json'),JSON.stringify({models}))
    let lab
    if (report.transport==='http') {
      server = spawn(process.execPath,[fixture,trace,'--port','0'],{cwd,env,stdio:['ignore','pipe','inherit']})
      const lines = createInterface({input:server.stdout})
      const [url] = await once(lines,'line',{signal:AbortSignal.timeout(10000)})
      lines.close()
      assert.match(url,/^http:\/\/127\.0\.0\.1:\d+\/mcp$/)
      lab = {type:'http',url}
    } else {
      lab = {type:'stdio',command:process.execPath,args:[fixture,trace]}
    }
    report.stage = 'scripted-model'
    const output = await cb('--model','lab-local','--output-format','json','--no-session-persistence',
      '--strict-mcp-config','--mcp-config',JSON.stringify({mcpServers:{lab}}),
      '--tools','WaitForMcpServers,NoDefer(mcp__lab__*)','--allowedTools','mcp__lab',
      '--permission-mode','dontAsk','--max-turns','10','-p','Read synthetic copper data.')
    if (provider.failure) throw provider.failure
    report.stage = 'client-result'
    const final = JSON.parse(output).at(-1)
    assert.equal(final.subtype,'success')
    assert.equal(final.result,'Done')
    assert.deepEqual(final.permission_denials,[])
    report.stage = 'mcp-events'
    report.events = (await readFile(trace,'utf8')).trim().split('\n').map(line=>JSON.parse(line))
    const expected = report.swapped ? cases.slice(4) : cases.slice(0,report.pageSize)
    assert.deepEqual(report.declared, expected.map(t=>'mcp__lab__'+t.tool).sort())
    assert.deepEqual(report.events, [
      {method:'initialize', protocol:'2025-11-25'},
      {method:'tools/list'},
      ...expected.map(({tool,args})=>({method:'tools/call',name:tool,args}))
    ])
    assert.deepEqual(report.calls.map(c=>c.tool),expected.map(c=>c.tool))
    report.missing = cases.filter(t=>!expected.includes(t)).map(t=>t.tool)
    report.coverage = report.calls.length + '/' + cases.length
    report.terminal = final.subtype
  } catch (err) {
    throw provider.failure ?? err
  } finally {
    provider.closeAllConnections()
    provider.close()
    if (server && server.exitCode===null && server.signalCode===null) {
      const closed = once(server,'close')
      server.kill()
      await closed
    }
  }
}

const root = await realpath(await mkdtemp(join(tmpdir(),'wb-calls-')))
try {
  if (mac) {
    assert(!root.startsWith('/Users/') && !process.execPath.startsWith('/Users/'))
    for (const file of ['package.json','package-lock.json']) await copyFile(join(import.meta.dirname,'..',file),join(root,file))
    await run('npm',['ci','--omit=optional','--ignore-scripts','--no-audit','--no-fund'],
      {cwd:root,env:{HOME:root,PATH:process.env.PATH},timeout:180000})
  }
  for (const [pageSize,swapped] of [[4,false],[4,true],[8,false]]) for (const transport of ['stdio','http']) {
    const report = {
      timestamp:new Date().toISOString(),client:'codebuddy',os:process.platform,release:release(),
      arch:process.arch,node:process.version,sourceSha256:digest(source),casesSha256:digest(suite),
      driver:'scripted-loopback',transport,pageSize,swapped,calls:[]
    }
    try {
      await check(root,report)
      report.stage = 'complete'
    } catch (err) {
      report.error = err.code ?? err.name
      process.exitCode = 1
    }
    console.log(JSON.stringify(report))
  }
} finally {
  await rm(root,{recursive:true,force:true,maxRetries:5})
}
