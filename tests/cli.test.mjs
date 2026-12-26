import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'

const here=fileURLToPath(new URL('../',import.meta.url))
const bin=join(here,'mcptest.mjs')
const server=join(here,'acceptance','server.mjs')
const node=process.execPath
function context(t) {
  const cwd=mkdtempSync(join(tmpdir(),'mcptest-cli-'))
  t.after(()=>rmSync(cwd,{recursive:true,force:true}))
  const file=name=>join(cwd,name)
  const env={MCPTEST_HOME:file('history'),HOME:cwd,PATH:cwd}
  if(process.env.SYSTEMROOT) env.SYSTEMROOT=process.env.SYSTEMROOT
  function cli(argv,status=0) {
    const result=spawnSync(node,[bin,...argv],{env,cwd,encoding:'utf8',timeout:30000})
    assert.equal(result.status,status,result.stderr+' '+result.stdout)
    return result.stdout
  }
  return {cli,file}
}

test('help, offline diagnostics and subscription gates',t=>{
  const {cli,file}=context(t)
  assert.match(cli(['--help']),/doctor/)
  assert.equal(JSON.parse(cli(['doctor','--json'])).offline,true)
  assert.equal(JSON.parse(cli(['harness','list','--json'])).codex,false)
  for(const cmd of [['generate'],['harness','codex']]) {
    cli([...cmd,'--out','private'],2)
    cli([...cmd,'--out','private','--use-subscription'],2)
  }
  assert(!existsSync(file('private')))
  cli(['unknown'],2)
  cli(['connect','--call','get_duration'],2)
  cli(['check','--call=get_duration'],2)
  cli(['validate','--config','missing.json'],2)
})

test('stdio delegation, checks, snapshots and offline handoff',t=>{
  const {cli,file}=context(t)
  const target=['--',node,server]
  assert.match(cli(['check',...target]),/PASS/i)
  assert.equal(JSON.parse(cli(['inspect','--json','--out','one',...target])).tools.length,8)
  cli(['inspect','--out','one',...target],2)
  cli(['analyze','--out','two',...target,'--faulty'])
  cli(['diff','one.json','two.json','--out','comparison'])
  cli(['handoff','pack','one.json','two.json','kit'])
  assert(existsSync(file('kit/share/catalog.json')))
  cli(['call','--tool','get_duration','--contains','72150',...target])
  cli(['call','--tool','get_duration','--contains','NO_SUCH_VALUE',...target],1)
  cli(['call','--tool','get_duration','--config',join(here,'universal/build.json'),'--args','{"oops":1}'],2)
})

test('offline demo and protected history',t=>{
  const {cli,file}=context(t)
  assert.deepEqual(JSON.parse(cli(['history','--json'])),[])
  cli(['demo'])
  const [row]=JSON.parse(cli(['history','--json']))
  assert(row.ok && row.kind==='demo')
  const folder=file('history/'+row.id)
  const fault=JSON.parse(readFileSync(join(folder,'report.json'))).runs[1]
  for (const name of ['Fix.md','events.jsonl']) {
    assert.deepEqual(readFileSync(join(folder,name)),readFileSync(join(folder,fault,name)))
  }
  assert.match(cli(['report','--run-id',row.id]),/10\/10/)
  assert.match(cli(['report','--run-id',row.id,'--fix']),/TIMEOUT/)
  assert.equal(JSON.parse(readFileSync(file('history/'+row.id+'/verification.json'))).cases,24)
  cli(['report','--run-id','../../foo'],2)
  cli(['demo','--out','history'],2)
})

test('real local Streamable HTTP plan, retest, baseline and failure exit',async t=>{
  const {cli,file}=context(t)
  const proc=spawn(node,[server,'--port','0'],{env:{}})
  t.after(()=>proc.kill())
  const [data]=await once(proc.stdout,'data')
  const plan=JSON.parse(readFileSync(join(here,'universal/build.json')))
  plan.endpoint=data.toString().trim()
  writeFileSync(file('plan.json'),JSON.stringify(plan))
  const args=['--config','plan.json']
  cli(['validate',...args])
  cli(['test',...args,'--token-env','MISSING'],2)
  cli(['test',...args,'--out','first'])
  assert.equal(JSON.parse(readFileSync(file('first/catalog.json'))).tools.length,8)
  assert.match(cli(['report','--dir','first']),/10\/10/)
  cli(['run',...args,'--baseline','first/report.json'])
  const [row]=JSON.parse(cli(['history','--json']))
  assert.match(cli(['report','--run-id',row.id]),/UNCHANGED/)
  plan.cases[0].expect[0].equals='wrong unit'
  writeFileSync(file('plan.json'),JSON.stringify(plan))
  cli(['run',...args,'--out','first'],2)
  cli(['run',...args,'--baseline','first/report.json'],2)
  cli(['test',...args,'--out','failed'],1)
  assert.match(cli(['report','--dir','failed','--fix']),/ASSERTION/)
})

test('offline design and retest with CI output and overwrite guard',t=>{
  const {cli,file}=context(t)
  const [a,b,c]=['normal','faulty','restored'].map(x=>join(here,'web','retest',x+'.json'))
  assert.match(cli(['design','--help']),/compile/)
  const broken=JSON.parse(cli(['retest',a,b,'--json','--out','repair.md'],1))
  assert.deepEqual(broken,{cases:10,failed:5,regressions:5,recovered:0,definitionsChanged:1})
  cli(['retest',b,c,'--out','repair.md'],2)
  assert.match(readFileSync(file('repair.md'),'utf8'),/unit/)
  assert.match(cli(['retest',b,c,'--en']),/5 recoveries/)
  cli(['retest',b,a],2)
  cli(['retest',a,a],2)
})

test('offline parity CLI identifies discrepancies and replays the capture',t=>{
  const {cli,file}=context(t)
  const read=name=>join(here,'parity','live',name+'.json')
  const args=['parity','--map',read('map'),'--web',read('web'),'--api',read('api'),'--mcp',read('mcp')]
  assert.equal(cli(args),readFileSync(join(here,'parity/live/report.md'),'utf8'))
  const a=file('a.json'),b=file('b.json')
  writeFileSync(a,'{"unit":"SECRET","v":1}')
  writeFileSync(b,'{"unit":"SECRET","v":2}')
  const output=cli(['parity','--auto','--api',a,'--mcp',b,'--json'],1)
  assert.equal(JSON.parse(output).passed,1)
  assert.doesNotMatch(output,/SECRET|unit/)
  cli([...args,'--auto'],2)
})
test('offline share package removes the original plan hash and reconstructs an assessment',t=>{
  const {cli,file}=context(t)
  const sample=join(here,'raw_client','evidence','normal.jsonl')
  cli(['share','pack','out',sample])
  const first=JSON.parse(readFileSync(sample,'utf8').split('\n')[0])
  const md=readFileSync(file('out/case.md'),'utf8')
  assert.ok(!md.includes(first.planHash)&&!md.includes(first.startedAt))
  assert.equal(JSON.parse(cli(['share','review','out/case.md','--json'])).kind,'BASELINE')
  cli(['share','pack','out',sample],2)
})
