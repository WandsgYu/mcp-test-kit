import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { spawn,spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { mkdtemp,readFile,writeFile,rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { inspect } from '../engine/inspect.mjs'
import { fingerprint } from '../engine/probe.mjs'
import { validate } from '../universal/plan.mjs'
import { draft,select,overview } from './drafts.mjs'
import { compile,verify } from './compile.mjs'

const cwd=fileURLToPath(new URL('./',import.meta.url))
const server=join(cwd,'../acceptance/server.mjs')
const snap=await inspect({command:[process.execPath,server]})
const doc=draft(snap)
function hashTool(t) {
  const {definitionHash,discoveredAt,...raw}=t
  t.definitionHash=fingerprint(raw)
}
function review() {
  const r=select(doc,['C015'])
  r.authorizeReadOnly=true
  r.endpoint='https://example.invalid/mcp'
  r.allowedTools=['get_price']
  r.selected[0].expectedSource='independent secret source'
  r.selected[0].expect=[{path:'value',equals:72150}]
  return r
}

test('deterministic catalog and draft do not grant execution authority',()=>{
  const next=structuredClone(snap)
  next.tools.reverse()
  next.tools.forEach(t=>{t.discoveredAt='later'})
  assert.deepEqual(draft(next),doc)
  assert.equal(doc.cases.length,22)
  assert.ok(doc.cases.every(c=>c.arguments===null && c.assertions===null))
  assert.match(overview(doc),/C015/)
  assert.throws(()=>validate(doc))
  assert.throws(()=>validate(select(doc,['C015'])))
  assert.throws(()=>compile(snap,doc,select(doc,['C015'])),/APPROVAL_REQUIRED/)
  assert.throws(()=>select(doc,['C015','C015']))
})
test('requires independent business expectations and exact allowlist',()=>{
  for (const edit of [
    r=>r.authorizeReadOnly=false,
    r=>r.allowedTools.push('get_inventory'),
    r=>r.selected[0].tool='get_inventory',
    r=>r.selected[0].expectedSource='',
    r=>r.selected[0].expect=[],
    r=>r.selected[0].expect=[{path:'value',type:'number'}],
    r=>r.selected[0].args={unrelated:true},
    r=>r.selected[0].rpcError=-32602,
    r=>r.endpoint='http://example.invalid/mcp'
  ]) {
    const r=review()
    edit(r)
    assert.throws(()=>compile(snap,doc,r))
  }
})
test('detects added or missing tools, versions, capabilities, hidden edits and altered contracts',()=>{
  const added=structuredClone(snap.tools[0])
  added.name='other'
  hashTool(added)
  for(const [code,edit] of [
    ['TOOL_ADDED',s=>s.tools.push(added)],
    ['TOOL_REMOVED',s=>s.tools.pop()],
    ['VERSION_OR_SERVER_CHANGED',s=>s.server.version='2'],
    ['CAPABILITY_OR_INSTRUCTIONS_CHANGED',s=>s.capabilities.prompts={}],
    ['DEFINITION_HASH_MISMATCH',s=>s.tools[0].description='tampered'],
    ['TOOL_DEFINITION_CHANGED',s=>{s.tools[0].description='revision';hashTool(s.tools[0])}]
  ]) {
    const copy=structuredClone(snap)
    edit(copy)
    assert.throws(()=>compile(copy,doc,review()),new RegExp(code))
  }
  const changed=structuredClone(doc)
  changed.cases[0].category='other'
  assert.throws(()=>compile(snap,changed,review()),/DRAFT_CHANGED/)
})
test('denies write hints and omits raw server prose, input defaults and independent values',()=>{
  const copy=structuredClone(snap)
  const t=copy.tools[0]
  t.description='private-value'
  t.inputSchema.properties.x={type:'string',default:'private-value'}
  t.annotations.destructiveHint=true
  hashTool(t)
  const blocked=draft(copy)
  assert.throws(()=>select(blocked,[blocked.cases.find(c=>c.tool===t.name).id]))
  assert.ok(!JSON.stringify(blocked).includes('private-value'))
  const {manifest,plan}=compile(snap,doc,review())
  assert.equal(manifest.planHash,validate(plan))
  assert.doesNotMatch(JSON.stringify(manifest),/secret|72150|example.invalid/)
})
test('boundary focus and array size are enforced by compiler',()=>{
  const r=review()
  r.allowedTools=['get_indicator_history']
  Object.assign(r.selected[0],{tool:r.allowedTools[0],id:'C006',args:{days:2}})
  assert.throws(()=>compile(snap,doc,r),/LOWER_BOUND/)
  r.selected[0].args.days=1
  r.selected[0].expect=[{path:'prices.0.value',equals:72150}]
  assert.doesNotThrow(()=>compile(snap,doc,r))
  r.selected[0].id='C008'
  assert.throws(()=>compile(snap,doc,r),/ARRAY_LENGTH/)
})
test('real CLI inspect → draft → manual fixture approval → compile → loopback HTTP runner',async t=>{
  const dir=await mkdtemp(join(cwd,'tmp-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const child=spawn(process.execPath,[server,'--port','0'],{cwd,env:{}})
  t.after(()=>child.kill())
  const endpoint=String((await once(child.stdout,'data'))[0]).trim()
  const run=(expected,...args)=>{
    const p=spawnSync(process.execPath,args,{cwd,env:{},encoding:'utf8',timeout:8000})
    assert.equal(p.status,expected,p.stderr+p.stdout)
  }
  const read=async path=>JSON.parse(await readFile(path))
  const prefix=join(dir,'a'),snapshot=prefix+'.json',out=join(dir,'draft')
  const draftFile=join(out,'draft.json'),file=join(dir,'approval.json')
  const target=join(dir,'compiled'),results=join(dir,'results')
  run(0,'../engine/cli.mjs','inspect','--out',prefix,endpoint)
  run(0,'cli.mjs','draft',snapshot,out)
  run(0,'cli.mjs','select',draftFile,file,'C008','C015')
  const compileArgs=['cli.mjs','compile',snapshot,draftFile,file,target]
  run(2,...compileArgs)
  run(2,'../universal/run.mjs',file,'--out',results)
  const approved=await read(file)
  Object.assign(approved,{authorizeReadOnly:true,endpoint,allowedTools:['get_price','get_indicator_history']})
  Object.assign(approved.selected[0],{args:{days:3},expectedSource:'synthetic quote sheet',expect:[{path:'prices',length:3}]})
  Object.assign(approved.selected[1],{expectedSource:'synthetic quote sheet',expect:[{path:'value',equals:72150},{path:'unit',equals:'元/吨'}]})
  await writeFile(file,JSON.stringify(approved))
  run(0,...compileArgs)
  run(2,...compileArgs)
  run(0,'../universal/run.mjs',join(target,'plan.json'),'--out',results)
  const result=await read(join(results,'report.json'))
  const manifest=await read(join(target,'manifest.json'))
  run(0,'cli.mjs','verify',join(target,'manifest.json'),join(results,'report.json'))
  assert.throws(()=>verify(manifest,{...result,calls:3}),/UNEXPECTED_CALL_COUNT/)
  const changed=structuredClone(result)
  changed.results[0].definitionHash='altered'
  assert.throws(()=>verify(manifest,changed),/OBSERVED_DEFINITION_HASH_MISMATCH/)
  assert.equal(result.counts.PASS,2)
  assert.equal(result.calls,2)
  assert.equal(result.planHash,manifest.planHash)
  assert.ok(result.results.every((r,i)=>r.definitionHash===manifest.approvals[i].definitionHash))
})

import { createServer } from 'node:http'
import { run as runPlan } from '../universal/runner.mjs'
import { markdown } from '../universal/report.mjs'

async function live(t) {
  const token='test-only-private-token'
  const state={calls:[],pages:[],sessions:0,version:'1',protocol:'2025-11-25',tools:['get_a','get_b'].map(name=>({
    name,description:'quote bearer '+token,inputSchema:{type:'object',properties:{token:{type:'string',description:'private'}}},
    annotations:{readOnlyHint:true}
  }))}
  const http=createServer(async(req,res)=>{
    let text=''
    for await(const b of req) text+=b
    const msg=JSON.parse(text)
    if(!msg.id) return res.writeHead(202).end()
    let result
    if(msg.method==='initialize') {
      state.sessions++
      result={protocolVersion:state.protocol,serverInfo:{name:'fixture',version:state.version},capabilities:{tools:{}}}
    } else if(msg.method==='tools/list') {
      const i=Number(msg.params.cursor ?? 0)
      state.pages.push(i)
      result={tools:state.tools.slice(i,i+1)}
      if(i+1<state.tools.length) result.nextCursor=String(i+1)
    } else if(msg.method==='tools/call') {
      state.calls.push(msg.params.name)
      if(state.timeout && state.calls.length===1) {
        state.tools[1].description='changed while disconnected'
        return
      }
      result={structuredContent:{value:1},content:[{type:'text',text:'1'}]}
    }
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({jsonrpc:'2.0',id:msg.id,result}))
  })
  await new Promise(resolve=>http.listen(0,'127.0.0.1',resolve))
  t.after(()=>{http.close();http.closeAllConnections()})
  const endpoint='http://127.0.0.1:'+http.address().port+'/mcp'
  const snapshot=await inspect({url:endpoint,token})
  const document=draft(snapshot)
  const approval=select(document,document.cases.filter(c=>c.category==='basic').map(c=>c.id))
  Object.assign(approval,{endpoint,allowedTools:['get_a','get_b'],authorizeReadOnly:true,timeoutMs:250})
  for(const c of approval.selected) Object.assign(c,{expect:[{path:'value',equals:1}],expectedSource:'fixture'})
  const {plan,manifest}=compile(snapshot,document,approval)
  state.pages=[]
  return {state,plan,manifest,token}
}

for(const [label,code,mutate] of [
  ['changed description on second page','TOOL_DEFINITION_CHANGED',s=>s.tools[1].description='new purpose'],
  ['changed input schema','TOOL_DEFINITION_CHANGED',s=>s.tools[1].inputSchema.properties.limit={type:'integer'}],
  ['destructive annotation','TOOL_DEFINITION_CHANGED',s=>s.tools[1].annotations.destructiveHint=true],
  ['additional tool on third page','TOOL_SET_CHANGED',s=>s.tools.push({...s.tools[0],name:'get_c'})],
  ['removed tool','TOOL_SET_CHANGED',s=>s.tools.pop()],
  ['changed server identity','SERVER_CHANGED',s=>s.version='2'],
  ['changed negotiated protocol','PROTOCOL_CHANGED',s=>s.protocol='2025-06-18']
]) test('before any call reject '+label,async t=>{
  const {state,plan,token}=await live(t)
  mutate(state)
  const r=await runPlan(plan,{token})
  assert.equal(r.error,code)
  assert.equal(r.ok,false)
  assert.equal(r.complete,false)
  assert.equal(r.counts.BLOCKED,2)
  assert.equal(r.calls,0)
  assert.deepEqual(state.calls,[])
  assert.equal(state.pages.length,state.tools.length)
  assert.equal(r.steps.at(-1).preflight.code,code)
  assert.notEqual(r.preflight[0].observedHash,r.preflight[0].expectedHash)
  assert.match(markdown(r,true),new RegExp(code))
  assert.ok(!JSON.stringify(r).includes(token))
})
test('legitimate page and property order changes plus credential masking preserve the approved definition',async t=>{
  const {state,plan,token,manifest}=await live(t)
  state.tools.reverse()
  state.tools[0]=Object.fromEntries(Object.entries(state.tools[0]).reverse())
  const r=await runPlan(plan,{token})
  assert.ok(r.ok)
  assert.equal(r.preflight[0].observedHash,manifest.bindingHash)
  assert.deepEqual(state.calls,['get_a','get_b'])
  assert.equal(verify(manifest,r).passed,2)
  const missing=structuredClone(r)
  missing.preflight=[]
  assert.throws(()=>verify(manifest,missing),/PREFLIGHT_MISMATCH/)
  assert.ok(!JSON.stringify(r).includes(token))
})
test('reconnect after a timeout repeats the catalog check before continuing',async t=>{
  const {state,plan,token}=await live(t)
  state.timeout=true
  const r=await runPlan(plan,{token})
  assert.equal(r.error,'TOOL_DEFINITION_CHANGED')
  assert.deepEqual(r.preflight.map(p=>p.code),['OK','TOOL_DEFINITION_CHANGED'])
  assert.equal(r.results[0].code,'TIMEOUT')
  assert.equal(r.results[1].status,'BLOCKED')
  assert.deepEqual(state.calls,['get_a'])
})
test('a partial, empty or malformed v2 binding cannot trigger network requests',async t=>{
  const {state,plan,token}=await live(t)
  assert.equal(plan.version,2)
  const before=state.sessions
  for (const binding of [undefined,{},null,{...plan.binding,protocol:'unknown'},{...plan.binding,definitionsHash:'abc'}]) {
    await assert.rejects(runPlan({...plan,binding},{token}),/complete binding/)
  }
  assert.equal(state.sessions,before)
  assert.deepEqual(state.calls,[])
})
test('blocked CLI report and events contain a full-page check and no business calls',async t=>{
  const {state,plan}=await live(t)
  state.tools[1].description='different purpose'
  const dir=await mkdtemp(join(cwd,'tmp-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const file=join(dir,'approved.json'),out=join(dir,'results')
  await writeFile(file,JSON.stringify(plan))
  const child=spawn(process.execPath,['../universal/run.mjs',file,'--out',out],{cwd,env:{}})
  const [exit]=await once(child,'exit')
  assert.equal(exit,1)
  const report=JSON.parse(await readFile(join(out,'report.json')))
  const events=(await readFile(join(out,'events.jsonl'),'utf8')).trim().split('\n').map(x=>JSON.parse(x))
  assert.equal(report.calls,0)
  assert.equal(report.counts.BLOCKED,2)
  assert.deepEqual(state.calls,[])
  assert.deepEqual(events.map(e=>e.method),['initialize','notifications/initialized','tools/list','tools/list'])
  assert.equal(events.at(-1).preflight.code,'TOOL_DEFINITION_CHANGED')
})
