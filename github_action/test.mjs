import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,readFileSync,writeFileSync,rmSync,symlinkSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {validate} from '../universal/plan.mjs'

const cwd=fileURLToPath(new URL('./',import.meta.url))
const sample=JSON.parse(readFileSync(join(cwd,'../monitor/example/plan.json')))
const fixture=fileURLToPath(new URL('../acceptance/server.mjs',import.meta.url))
const token='ephemeral_test_credential_58923'
const endpoint='https://approved.example.org/mcp'
const environment=Object.fromEntries(['PATH','SystemRoot','SYSTEMROOT','WINDIR','TEMP','TMP','TMPDIR'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
const cli=(args,env=environment)=>spawnSync(process.execPath,args,{cwd,env,encoding:'utf8',timeout:10000})
const read=path=>existsSync(path)?readFileSync(path,'utf8'):''
function harness(t) {
  const dir=mkdtempSync(join(cwd,'tmp-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const path=join(dir,'approved.json'),fixtureImport=join(dir,'loopback.mjs')
  const plan={...structuredClone(sample),endpoint}
  plan.cases[0].id='secretCaseId'
  const env={...environment,GITHUB_ACTIONS:'true',GITHUB_WORKSPACE:dir,GITHUB_STEP_SUMMARY:join(dir,'summary.md'),
    GITHUB_OUTPUT:join(dir,'outputs.txt'),GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:'refs/heads/main',
    MCP_EVENT:'workflow_dispatch',MCP_REF:'refs/heads/main',MCP_DEFAULT_BRANCH:'main',MCP_AUTH_MODE:'bearer',
    MCP_TEST_BEARER:token,MCP_PLAN_PATH:'approved.json',MCP_ALLOWED_ENDPOINT:endpoint,MCP_PLAN_SHA256:validate(plan),
    REQUEST_LOG:join(dir,'requests.txt'),FIXTURE_SERVER:fixture}
  writeFileSync(path,JSON.stringify(plan))
  // Test-only fetch routing: use the production validation path, bind outgoing requests
  // to a real local MCP process, and abort if the requested destination changes.
  writeFileSync(fixtureImport,`
    import {spawn} from 'node:child_process'
    import {once} from 'node:events'
    import {appendFileSync} from 'node:fs'
    const token=process.env.MCP_TEST_BEARER
    const endpoint=process.env.MCP_ALLOWED_ENDPOINT
    const fetchImpl=globalThis.fetch
    let child,url
    globalThis.fetch=async (target,opts)=>{
      appendFileSync(process.env.REQUEST_LOG,JSON.parse(opts.body).method+'\\n')
      if(target!==endpoint || opts.redirect!=='manual' || opts.headers.Authorization!==(token?'Bearer '+token:undefined))throw Error()
      if(!child) {
        child=spawn(process.execPath,[process.env.FIXTURE_SERVER,'--port','0'],{env:{}})
        child.unref()
        child.stdin.unref()
        child.stderr.unref()
        url=String((await once(child.stdout,'data'))[0]).trim()
        child.stdout.unref()
        process.on('exit',()=>child.kill())
      }
      return fetchImpl(url,opts)
    }
  `)
  function execute(edits={}) {
    const p=cli(['--import',new URL('./'+dir.split(/[\\/]/).at(-1)+'/loopback.mjs',import.meta.url).href,'run.mjs'],{...env,...edits})
    const summary=read(env.GITHUB_STEP_SUMMARY), outputs=read(env.GITHUB_OUTPUT), requests=read(env.REQUEST_LOG)
    const text=p.stdout+p.stderr+summary+outputs
    for (const blocked of [token,endpoint,'secretCaseId','get_duration','72150','毫秒','860','value','127.0.0.1','approved.json',env.MCP_PLAN_SHA256]) assert.ok(!text.includes(blocked))
    return {code:p.status,summary,outputs,requests}
  }
  return {execute,plan,path,env}
}
test('production sample digest and workflow metadata agree',()=>{
  const p=cli(['run.mjs','digest','../monitor/example/plan.json'])
  assert.equal(p.status,0)
  assert.equal(p.stdout.trim(),validate(sample))
  assert.ok(read(join(cwd,'smoke.yml')).includes(validate(sample)))
  assert.equal(read(join(cwd,'smoke-endpoint.txt')).trim(),sample.endpoint)
  assert.doesNotMatch(read(join(cwd,'smoke.yml')),/(pull_request|uses: actions|upload-artifact|secrets\.)/)
  assert.ok(read(join(cwd,'action.yml')).includes('shell: bash'))
})
for(const auth of ['none','bearer'])test('three real local tool calls with '+auth+' and aggregate-only output',t=>{
  const {execute}=harness(t)
  const r=execute(auth==='none'?{MCP_TEST_BEARER:'',MCP_AUTH_MODE:'none'}:{})
  assert.equal(r.code,0)
  assert.match(r.summary,/\| 3 \| 0 \| 0 \| 0 \| 3 \|/)
  assert.match(r.outputs,/^status=PASS\npassed=3\nfailed=0\nblocked=0\nerrors=0\ncalls=3\n$/)
  assert.equal(r.requests.match(/tools\/call/g)?.length,3)
})
test('refuse pull requests, tags, unofficial refs, endpoint changes, missing secrets and mismatched hashes before fetch',t=>{
  const {execute}=harness(t)
  for(const edits of [{GITHUB_EVENT_NAME:'pull_request'},{MCP_EVENT:'pull_request_target'},{GITHUB_REF:'refs/tags/preview'},
    {MCP_REF:'refs/heads/other'},{MCP_ALLOWED_ENDPOINT:'https://attacker.invalid/mcp'},{MCP_PLAN_SHA256:'0'.repeat(64)},
    {MCP_TEST_BEARER:''},{MCP_AUTH_MODE:'none'},{MCP_PLAN_PATH:'../approved.json'}]) {
    const r=execute(edits)
    assert.equal(r.code,2)
    assert.equal(r.requests,'')
    assert.match(r.outputs,/status=REFUSED/)
  }
})
test('malicious plan endpoint blocked even if caller passes a recomputed digest',t=>{
  const {execute,plan,path}=harness(t)
  plan.endpoint='https://other.example.org/mcp'
  writeFileSync(path,JSON.stringify(plan))
  const r=execute({MCP_PLAN_SHA256:validate(plan)})
  assert.equal(r.code,2)
  assert.equal(r.requests,'')
})
test('changed business inputs rejected before fetch, controlled assertion failure after reapproval',t=>{
  const {execute,plan,path}=harness(t)
  plan.cases[1].expect[0].equals=1234567
  writeFileSync(path,JSON.stringify(plan))
  const refused=execute()
  assert.equal(refused.code,2)
  assert.equal(refused.requests,'')
  const r=execute({MCP_PLAN_SHA256:validate(plan)})
  assert.equal(r.code,1)
  assert.match(r.outputs,/status=FAIL\npassed=2\nfailed=1/)
  assert.doesNotMatch(r.summary,/1234567/)
})
test('v2 definition mismatch has no business calls',t=>{
  const {execute,plan,path}=harness(t)
  plan.binding.definitionsHash='0'.repeat(64)
  writeFileSync(path,JSON.stringify(plan))
  const r=execute({MCP_PLAN_SHA256:validate(plan)})
  assert.equal(r.code,1)
  assert.match(r.outputs,/status=INCOMPLETE/)
  assert.match(r.outputs,/calls=0/)
  assert.doesNotMatch(r.requests,/tools\/call/)
})
test('symbolic links are rejected',{skip:process.platform==='win32'},t=>{
  const {execute,path,env}=harness(t)
  symlinkSync(path,join(env.GITHUB_WORKSPACE,'link.json'))
  const r=execute({MCP_PLAN_PATH:'link.json'})
  assert.equal(r.code,2)
  assert.equal(r.requests,'')
})
