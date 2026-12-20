// Only client measurements leave this module. No plan, endpoint, original digest or timestamps.
import {createHmac,randomBytes,createHash} from 'node:crypto'
import {isDeepStrictEqual as same} from 'node:util'
import {compare} from '../raw_client/compare.mjs'
import {approve} from '../raw_client/guard.mjs'
import {fingerprint} from '../engine/probe.mjs'

const format='mcp-client-pack/1'
const clients=['pi','workbuddy']
const labels={pi:'Pi',workbuddy:'WorkBuddy Code CLI'}
const hex=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x)
const need=(ok,code='INVALID_PACK')=>{if(!ok)throw Object.assign(new Error(code),{code})}
function fields(obj,names){
  need(obj&&same(Object.keys(obj).sort(),names.split(' ').sort()))
}
const revisions=['identityHash','namesHash','definitionsHash']
const alias=(key,kind,value)=>createHmac('sha256',key).update(kind+'\0'+value).digest('hex')
const checksum=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')

// Construct by projection from the verifier's validated whitelist, never by copying user fields.
function project(result,reports){
  return result.clients.map(s=>{
    const raw=reports.find(r=>r.client===s.client)
    return {client:s.client,version:s.version,node:s.node,arch:s.arch,release:s.release,
      clientPages:s.clientPages,tools:s.tools,requests:s.requests,scanPages:raw.scans.map(scan=>scan.pages),
      sessionCloseWarning:s.sessionCloseWarning,
      results:result.cases.map(c=>{
        const {callMs,...assessment}=c[s.client]
        return assessment
      })}
  })
}

function encodePair(reports,plan,key){
  const result=compare(reports)
  const {planHash,protocol}=result
  let binding=null
  if(plan!==undefined){
    need(plan?.version===2&&approve(plan,plan.endpoint)===planHash&&plan.binding.protocol===protocol,'LOCAL_PLAN_MISMATCH')
    need(plan.cases.length===result.summary.total&&plan.allowedTools.length<=result.clients[0].tools,'LOCAL_PLAN_MISMATCH')
    for(const [index,c] of result.cases.entries()){
      for(const client of clients)for(const side of ['server','client']){
        need((c[client][side]?.failed??[]).every(n=>n<=plan.cases[index].expect.length),'LOCAL_PLAN_MISMATCH')
      }
    }
    const {binding:catalog,...task}=plan
    binding={task:alias(key,'task',fingerprint(task))}
    for(const name of revisions)binding[name]=alias(key,name,catalog[name])
  }
  return {planRef:alias(key,'plan',planHash),protocol,binding,clients:project(result,reports)}
}

export function pack(pairs,plans=[]){
  need(Array.isArray(pairs)&&[1,2].includes(pairs.length)&&(plans.length===0||plans.length===pairs.length),'PAIR_REQUIRED')
  const key=randomBytes(32)
  let rounds
  try {rounds=pairs.map((pair,i)=>encodePair(pair,plans[i],key))}
  finally{key.fill(0)}
  if(rounds.length===2){
    const end=Math.max(...pairs[0].map(r=>Date.parse(r.startedAt)+r.durationMs))
    const next=Math.min(...pairs[1].map(r=>Date.parse(r.startedAt)))
    need(end<=next&&pairs[0].every(r=>Date.parse(r.startedAt)<next),'ORDER')
    if(rounds[0].planRef!==rounds[1].planRef){
      need(plans.length===2,'NEED_BOTH_PLANS')
      const task=({binding,...rest})=>rest
      need(same(task(plans[0]),task(plans[1])),'TASK_CHANGED')
    }
  }
  const payload={format,rounds}
  const file={...payload,checksum:checksum(payload)}
  inspect(file)
  return file
}

// compare() also checks timing field types. Slots below are internal validation sentinels
// for redacted fields only. They never enter a report, timestamp, difference or duration.
function replay(round){
  fields(round,'planRef protocol binding clients')
  need(hex(round.planRef)&&Array.isArray(round.clients)&&round.clients.length===2)
  if(round.binding!==null){
    fields(round.binding,'task identityHash namesHash definitionsHash')
    need(Object.values(round.binding).every(hex))
  }
  const reports=round.clients.map(c=>{
    need(Array.isArray(c.results)&&c.results.length<=30&&Array.isArray(c.scanPages)&&c.scanPages.length<=31)
    return {format:'mcp-local-client/1',driver:'scripted',completed:true,os:'darwin',client:c.client,
      version:c.version,release:c.release,node:c.node,arch:c.arch,protocol:round.protocol,planHash:round.planRef,
      startedAt:new Date(0).toISOString(),durationMs:0,clientPages:c.clientPages,requests:c.requests,
      scans:c.scanPages.map(pages=>({tools:c.tools,pages,code:'OK'})),
      ...(c.sessionCloseWarning?{warning:'SESSION_CLOSE'}:{}),ok:c.results.every(r=>r.code==='OK'),
      results:c.results.map((r,i)=>({...r,case:i+1,attempted:r.visible,...(r.visible?{callMs:0}:{})}))}
  })
  const result=compare(reports)
  need(same(project(result,reports),round.clients),'UNEXPECTED_FIELDS')
  const stats=result.clients.map(({startedAt,durationMs,...s})=>s)
  const cases=result.cases.map(({case:n,signals})=>({case:n,signals,pi:round.clients[0].results[n-1],workbuddy:round.clients[1].results[n-1]}))
  return {protocol:result.protocol,summary:result.summary,clients:stats,cases}
}

export function inspect(file){
  fields(file,'format rounds checksum')
  need(file.format===format&&Array.isArray(file.rounds)&&[1,2].includes(file.rounds.length))
  need(checksum({format,rounds:file.rounds})===file.checksum,'CHECKSUM')
  const diagnoses=file.rounds.map(replay)
  const [a,b]=file.rounds
  if(!b)return {format:'mcp-client-diagnosis/1',kind:'BASELINE',diagnoses}
  need(Boolean(a.binding)===Boolean(b.binding)&&diagnoses[0].summary.total===diagnoses[1].summary.total)
  const changes=[]
  if(a.protocol!==b.protocol)changes.push('protocol')
  if(a.binding){
    need(a.binding.task===b.binding.task,'TASK_CHANGED')
    for(const name of revisions)if(a.binding[name]!==b.binding[name])changes.push(name)
  }
  const identical=a.planRef===b.planRef
  need(identical?changes.length===0:!!a.binding&&changes.length>0,'BINDING_CONFLICT')
  if(identical)need(a.clients[0].tools===b.clients[0].tools,'CATALOG_OR_CASE_COUNT')
  const environments=clients.filter((_,i)=>['version','node','arch','release'].some(k=>a.clients[i][k]!==b.clients[i][k]))
  const deltas=diagnoses[0].cases.map((previous,i)=>{
    const next=diagnoses[1].cases[i]
    const change=k=>{
      const left=previous[k],right=next[k]
      if(same(left,right))return 'SAME'
      if(!left.visible&&right.visible)return 'NOW_VISIBLE'
      if(left.visible&&!right.visible)return 'NOW_HIDDEN'
      if(right.code==='OK'&&left.code!=='OK')return 'NOW_PASSING'
      if(left.code==='OK'&&right.code!=='OK')return 'NOW_FAILING'
      return 'CHANGED'
    }
    return {case:i+1,pi:change('pi'),workbuddy:change('workbuddy')}
  })
  return {format:'mcp-client-diagnosis/1',kind:identical?'SAME_PLAN':'REBOUND_TASK',changes,environments,deltas,diagnoses}
}

export function reviewAgainst(file,baseline){
  const current=inspect(file)
  const original=inspect(baseline)
  need(current.diagnoses.length===2&&original.kind==='BASELINE','BASELINE_REQUIRED')
  const left=file.rounds[0],right=baseline.rounds[0]
  // Each export rotates its aliases. Reconcile only the observable fields.
  need(left.protocol===right.protocol&&same(left.clients,right.clients),'BASELINE_DIFFERENT')
  return {...current,baselineCheck:'ANONYMOUS_MEASUREMENTS_MATCH'}
}

const tips={
  VISIBILITY_DIFF:'仅一端声明工具，核对读取页数、名称和工具暴露方式。',
  BOTH_HIDDEN:'两端均未声明工具，先检查工具清单和授权列表。',
  SERVER_ASSERTION:'按本机计划里的判据序号检查服务结果、测试数据及类型。',
  CLIENT_ASSERTION:'核对客户端带回的文本是否保留原始字段及类型。',
  FORMAT:'检查是否只有一个可解析的文本块，并核对错误内容。',
  RETURN_PATH:'服务判据通过、客户端回传未通过，对照结构化结果与文本转换。',
  SERVER_DIFF:'两次服务侧结果判定有差异，复核测试身份、数据版本及时间窗口。',
  CLIENT_DIFF:'两端回传判定有差异，检查客户端解析和格式转换。'
}
const statuses={SAME:'相同',NOW_VISIBLE:'变为可见',NOW_HIDDEN:'变为不可见',NOW_PASSING:'本次通过',NOW_FAILING:'本次未通过',CHANGED:'判定变化'}
const changesText={identityHash:'服务身份',namesHash:'工具集合',definitionsHash:'工具定义摘要',protocol:'协议'}
const cell=v=>v.code+(v.failed?.length?'（'+v.failed.join('、')+'）':'')
const columns=r=>r.visible?[cell(r.server),cell(r.client)]:['未调用','工具不可见']
export function report(file){
  const result=inspect(file)
  const lines=['# 客户端差异核对','','客户本机记录 · macOS · 只读代理 · 固定脚本驱动真实 CLI，无模型推理。','']
  if(result.kind!=='BASELINE'){
    lines.push('## 两轮对照','')
    if(result.kind==='REBOUND_TASK')lines.push('同任务重新绑定，前后属于两份计划。变化项为'+result.changes.map(k=>changesText[k]).join('、')+'。请单独核实新授权及服务身份，勿将结果变化归因于某一项调整。','')
    else lines.push('同一计划复测。执行身份与数据时间窗口仍需本机核对。','')
    if(result.environments.length)lines.push('运行环境或版本变化涉及 '+result.environments.map(k=>labels[k]).join('、')+'。','')
    lines.push('| 序号 | Pi | WorkBuddy Code CLI |','|---:|---|---|')
    for(const x of result.deltas)lines.push('| '+[x.case,statuses[x.pi],statuses[x.workbuddy]].join(' | ')+' |')
    lines.push('')
  }
  for(const [i,d] of result.diagnoses.entries()){
    const s=d.summary
    lines.push('## '+(i?'复测':'首轮')+' · 双端通过 '+s.bothPassed+' / '+s.total,'','上游协议 '+d.protocol+'。','',
      '| 客户端 | Darwin / 架构 / Node | 已读页 / 总页 | 目录工具 | 调用 | 通过 |','|---|---|---:|---:|---:|---:|')
    for(const x of d.clients)lines.push('| '+[labels[x.client]+' '+x.version,[x.release,x.arch,x.node].join(' / '),x.clientPages+' / '+x.catalogPages,x.tools,x.calls,x.passed].join(' | ')+' |')
    lines.push('','| 序号 | Pi 服务 | Pi 回传 | WorkBuddy 服务 | WorkBuddy 回传 |','|---:|---|---|---|---|')
    for(const c of d.cases)lines.push('| '+[c.case,...columns(c.pi),...columns(c.workbuddy)].join(' | ')+' |')
    lines.push('')
    for(const [signal,tip] of Object.entries(tips)){
      const ids=d.cases.filter(c=>c.signals.includes(signal)).map(c=>c.case)
      if(ids.length)lines.push('- 用例 '+ids.join('、')+' · '+tip)
    }
    if(d.clients.some(c=>c.sessionCloseWarning))lines.push('- 检查上游会话清理。')
    lines.push('')
  }
  lines.push('## 证据范围','','括号内为本机计划从 1 开始的失败判据序号。工具不可见时缺少实际调用和返回证据。','',
    '本包记录客户导出的判定及版本。未附目标、计划原文、工具名称、参数、业务值、原始时间和授权材料。客户需保留这些材料以便内部复核。运营可重算判定差异，执行来源、授权和业务事实仍需独立核实。','')
  return lines.join('\n')
}
export function markdown(file){
  return report(file)+'\n## 供离线导入的匿名记录\n\n```json\n'+JSON.stringify(file,null,2)+'\n```\n'
}
