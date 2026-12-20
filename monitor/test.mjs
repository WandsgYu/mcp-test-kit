import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,readFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {spawn,execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {once} from 'node:events'
import {validate} from '../universal/plan.mjs'
const root=fileURLToPath(new URL('../',import.meta.url))
const fixture=name=>JSON.parse(readFileSync(join(root,'monitor/example',name+'.json'),'utf8'))
const runner=promisify(execFile)
function work(t){
  const dir=mkdtempSync(join(tmpdir(),'monitor-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return {dir,call:async(extra=[],count=1,max=3)=>{
    try{
      const {stdout}=await runner(process.execPath,[join(root,'mcptest.mjs'),'monitor','--config','p.json','--out','history','--count',String(count),'--interval','60','--max-calls',String(max),...extra],
        {env:{...Object.fromEntries(['SystemRoot','PATH'].filter(k=>process.env[k]).map(k=>[k,process.env[k]])),SAMPLE_TOKEN:'only-for-loopback'},cwd:dir,timeout:8000})
      return {code:0,stdout}
    }catch({code,stdout,stderr}){return {code,stdout,stderr}}
  }}
}
test('same plan and three real outcomes for web and CLI',()=>{
  const hash=validate(fixture('plan'))
  for(const client of ['browser','cli']){
    const r=fixture(client)
    assert.equal(r.planHash,hash)
    assert.equal(r.calls,3)
    assert.equal(r.counts.PASS,3)
    assert.equal(r.preflight[0].expectedHash,r.preflight[0].observedHash)
  }
})
test('reject unauthorized count and token target before creating schedule', async t=>{
  const {dir,call}=work(t)
  writeFileSync(join(dir,'p.json'),JSON.stringify(fixture('plan')))
  assert.equal((await call([],3,8)).code,2)
  const result=await call(['--token-env','SAMPLE_TOKEN','--allow-endpoint','https://example.org/mcp'])
  assert.equal(result.code,2)
  assert.doesNotMatch(result.stderr+result.stdout,/only-for-loopback/)
  assert.ok(!existsSync(join(dir,'history')))
})
for(const fault of [false,true])test(fault?'changed catalog stops future slots without calls':'single bounded execution and protected output',async t=>{
  const {dir,call}=work(t)
  const server=spawn(process.execPath,[join(root,'acceptance/server.mjs'),'--port','0',...(fault?['--faulty']:[])])
  t.after(()=>server.kill())
  const url=String((await once(server.stdout,'data'))[0]).trim()
  writeFileSync(join(dir,'p.json'),JSON.stringify({...fixture('plan'),endpoint:url}))
  const result=await call([],fault?2:1,6)
  assert.equal(result.code,fault?1:0,result.stderr)
  const data=JSON.parse(readFileSync(join(dir,'history/index.jsonl'),'utf8'))
  assert.equal(data.spent,fault?0:3)
  assert.equal(data.status,fault?'INCOMPLETE':'PASS')
  assert.equal((await call()).code,2)
})
