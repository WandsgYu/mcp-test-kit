import {createHash} from 'node:crypto'
import {isDeepStrictEqual as equal} from 'node:util'

export class HistoryError extends Error {}
function ensure(ok,code='INVALID_REPORT') {
  if (!ok) throw new HistoryError(code)
}
const pattern=(text,re)=>typeof text==='string' && re.test(text)
const digest=text=>pattern(text,/^[0-9a-f]{64}$/)
const id=text=>pattern(text,/^[A-Za-z0-9_.-]{1,128}$/)
const sha=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const alias=(letter,index)=>letter+String(index+1).padStart(2,'0')
const observed=x=>x.status==='PASS'||x.status==='FAIL'
const protocols=/^20\d\d-(?:0[1-9]|1[012])-(?:0[1-9]|[12]\d|3[01])$/
function project(input) {
  ensure(input?.format==='mcp-business/1' && digest(input.planHash)
    && pattern(input.runId,/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i)
    && pattern(input.startedAt,/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/)
    && Number.isFinite(Date.parse(input.startedAt)) && typeof input.complete==='boolean'
    && Array.isArray(input.results) && input.results.length>0 && input.results.length<=30)
  ensure(input.protocol===undefined || pattern(input.protocol,protocols))
  const ids=new Set()
  const rows=input.results.map(r=>{
    ensure(id(r?.id) && !ids.has(r.id) && id(r.tool) && ['PASS','FAIL','ERROR','BLOCKED'].includes(r.status)
      && Number.isFinite(r.ms) && r.ms>=0 && r.ms<=1800000 && (r.definitionHash===undefined || digest(r.definitionHash)))
    ids.add(r.id)
    if (observed(r)) ensure(digest(r.definitionHash) && input.protocol!==undefined)
    const timeout=r.code==='TIMEOUT'
    ensure(!timeout || r.status!=='PASS')
    return {id:r.id,tool:r.tool,status:r.status,ms:r.ms,timeout,hash:r.definitionHash??null}
  })
  ensure(!input.complete || rows.every(observed))
  return {id:input.runId.toLowerCase(),plan:input.planHash,at:new Date(input.startedAt).toISOString(),
    protocol:input.protocol??null,complete:input.complete,rows}
}

function timing(rows) {
  const ms=rows.filter(x=>observed(x) && !x.timeout).map(x=>x.ms).sort((a,b)=>a-b)
  const n=ms.length
  return {n,timeouts:rows.filter(x=>x.status==='FAIL' && x.timeout).length,
    min:n?ms[0]:null,
    median:n?+((ms[Math.floor((n-1)/2)]+ms[Math.floor(n/2)])/2).toFixed(3):null,
    p95:n>=20?ms[Math.ceil(.95*n)-1]:null,max:n?ms[n-1]:null}
}
function counts(rows) {
  const result={PASS:0,FAIL:0,ERROR:0,BLOCKED:0}
  for (const x of rows) result[x.status]++
  return result
}
function trend(rows) {
  const regressions=[],recoveries=[]
  let consecutive=0,episodes=0,intermittent=false
  let previous
  for (const row of rows) {
    const adjacent=previous && row.index===previous.index+1 && observed(previous) && observed(row)
    if (adjacent && row.status!==previous.status) {
      if(row.status==='FAIL') regressions.push(row.run)
      else recoveries.push(row.run)
    }
    if (!adjacent || previous.definition!==row.definition) episodes=0
    if (row.status==='FAIL' && (!adjacent || previous.status!=='FAIL' || previous.definition!==row.definition)) episodes++
    if (episodes>=2) intermittent=true
    consecutive=row.status!=='FAIL'?0:adjacent?consecutive+1:1
    previous=row
  }
  const latest=rows.at(-1)
  let state
  if (!observed(latest)) state='UNAVAILABLE'
  else if (consecutive>=2) state='PERSISTENT_FAILURE'
  else if (recoveries.at(-1)===latest.run) state='RECOVERED'
  else if (regressions.at(-1)===latest.run) state=regressions.length===1 && !intermittent?'FIRST_REGRESSION':'RECURRENT_FAILURE'
  else if (latest.status==='FAIL') state='FAIL_WITHOUT_BASELINE'
  else if (rows.length===1 || rows.at(-2).index!==latest.index-1 || !observed(rows.at(-2))) state='PASS_WITHOUT_BASELINE'
  else state='PASS'
  return {state,consecutiveFailures:consecutive,firstRegression:regressions[0]??null,regressions,recoveries,
    intermittent,counts:counts(rows),latencyMs:timing(rows)}
}
function group(runs) {
  const map=new Map()
  const key=JSON.stringify(runs[0].rows.map(x=>[x.id,x.tool]))
  const toolAliases=new Map(),versions=new Map()
  let lastTime
  const history=runs.map((r,index)=>{
    ensure(lastTime!==r.at,'AMBIGUOUS_ORDER')
    lastTime=r.at
    ensure(JSON.stringify(r.rows.map(x=>[x.id,x.tool]))===key,'CASE_SET_CHANGED')
    const run=alias('R',index)
    const contract=r.protocol && r.rows.every(x=>x.hash)
      ? sha([r.protocol,r.rows.map(x=>x.hash)]) : null
    let version=null
    if(contract) {
      if(!versions.has(contract)) versions.set(contract,{id:alias('V',versions.size),protocol:r.protocol,runs:[],rows:[]})
      const v=versions.get(contract)
      v.runs.push(run)
      v.rows.push(...r.rows)
      version=v.id
    }
    for (const x of r.rows) {
      if (!toolAliases.has(x.tool)) toolAliases.set(x.tool,alias('T',toolAliases.size))
      if (!map.has(x.id)) map.set(x.id,{id:alias('C',map.size),tool:toolAliases.get(x.tool),rows:[],hashes:new Map()})
      const c=map.get(x.id)
      const hash=x.hash?sha([r.protocol,x.hash]):null
      if(hash && !c.hashes.has(hash)) c.hashes.set(hash,alias('D',c.hashes.size))
      c.rows.push({run,index,version,status:x.status,ms:x.ms,timeout:x.timeout,definition:c.hashes.get(hash)??null})
    }
    return {run,at:r.at,version,complete:r.complete,counts:counts(r.rows),latencyMs:timing(r.rows)}
  })
  const cases=[...map.values()].map(c=>{
    const byVersion=[]
    for (const v of versions.values()) {
      const subset=c.rows.filter(x=>x.version===v.id)
      byVersion.push({version:v.id,...trend(subset)})
    }
    return {id:c.id,tool:c.tool,...trend(c.rows),byVersion,
      history:c.rows.map(r=>({run:r.run,status:r.status,timeout:r.timeout && r.status==='FAIL',definition:r.definition}))}
  })
  const byVersion=[...versions.values()].map(v=>({version:v.id,protocol:v.protocol,runs:v.runs,counts:counts(v.rows),latencyMs:timing(v.rows)}))
  return {planRef:runs[0].plan.slice(0,12),history,versions:byVersion,cases,
    totals:{counts:counts(runs.flatMap(r=>r.rows)),incompleteRuns:runs.filter(r=>!r.complete).length,
      persistent:cases.filter(c=>c.state==='PERSISTENT_FAILURE').length,
      firstRegressionNow:cases.filter(c=>c.state==='FIRST_REGRESSION').length,
      recoveredNow:cases.filter(c=>c.state==='RECOVERED').length,
      intermittent:cases.filter(c=>c.intermittent).length,
      unavailableNow:cases.filter(c=>c.state==='UNAVAILABLE').length}}
}

export function summarize(inputs) {
  ensure(Array.isArray(inputs) && inputs.length>0 && inputs.length<=1000,'REPORT_COUNT')
  const seen=new Map(), plans=new Map()
  for (const input of inputs) {
    const r=project(input)
    if(seen.has(r.id)) {
      ensure(equal(seen.get(r.id),r),'CONFLICTING_RUN_ID')
      continue
    }
    seen.set(r.id,r)
    if(!plans.has(r.plan)) plans.set(r.plan,[])
    plans.get(r.plan).push(r)
  }
  const groups=[...plans.keys()].sort().map((plan,i)=>({id:alias('P',i),
    ...group(plans.get(plan).sort((a,b)=>a.at.localeCompare(b.at)))}))
  return {format:'mcp-regression/1',runs:seen.size,duplicates:inputs.length-seen.size,
    methods:{time:'UTC',latency:'PASS and FAIL responses excluding timeout',p95:'nearest rank, n >= 20',
      version:'protocol + observed case definition hashes',intermittent:'two failure episodes separated by a pass under one continuous case definition'},
    groups}
}
