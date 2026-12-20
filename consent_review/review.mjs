#!/usr/bin/env node
// Standalone customer verifier. Only local file I/O and Node builtins.
import {createHash} from 'node:crypto'
import {isDeepStrictEqual as same} from 'node:util'
import {lstatSync,readFileSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

class Invalid extends Error {}
function need(ok,reason='文件结构错误') { if(!ok) throw new Invalid(reason) }
const match=(s,r)=>typeof s==='string' && r.test(s)
const keys=(o,k)=>need(object(o)&&same(Object.keys(o).sort(),k.split(' ').sort()))
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)
const amount=(n,min=0,max=1e8)=>Number.isSafeInteger(n)&&n>=min&&n<=max
const hash=s=>match(s,/^[a-f0-9]{64}$/)
const day=86400000
const yuan=n=>(n/100).toFixed(2)
const normalize=s=>s.replaceAll('\r\n','\n').trim()
export function read(file) {
  const info=lstatSync(file)
  need(info.isFile()&&info.size<=16*1024*1024,'需要普通文件，最大 16 MiB')
  return new TextDecoder('utf-8',{fatal:true}).decode(readFileSync(file))
}
// Compare decimal significant digits before and after JSON number conversion.
function decimal(s) {
  const [base,power='0']=s.toLowerCase().split('e')
  const [whole,fraction='']=base.split('.')
  const digits=(whole+fraction).replace('-','').replace(/^0+/,'')
  if(!digits) return '0'
  let end=digits.length
  while(digits[end-1]==='0') end--
  const coefficient=digits.slice(0,end)
  return (s.startsWith('-')?'-':'')+coefficient+'e'+(Number(power)-fraction.length+digits.length-coefficient.length)
}
export function parse(raw) {
  const value=JSON.parse(raw,(_,v,ctx)=>{
    if(typeof v==='number') need(Number.isFinite(v)&&(!Number.isInteger(v)||Number.isSafeInteger(v))
      &&decimal(ctx.source)===decimal(String(v)),'数字超出精度')
    return v
  })
  // JSON.parse has checked the grammar. Reject even escaped duplicate names.
  const stack=[]
  for(const [token] of raw.matchAll(/"(?:\\.|[^"\\])*"\s*:?|[{}]/g)) {
    if(token==='{') stack.push(new Set())
    else if(token==='}') stack.pop()
    else if(token.endsWith(':')) {
      const key=JSON.parse(token.slice(0,-1))
      need(!stack.at(-1).has(key),'JSON 字段重名')
      stack.at(-1).add(key)
    }
  }
  return value
}
export function time(value) {
  need(match(value,/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/) && Number.isFinite(Date.parse(value)),'TIME')
  const parts=value.slice(0,19)
  need(new Date(parts+'Z').toISOString().slice(0,19)===parts,'TIME')
  return Date.parse(value)
}
export const iso=ms=>new Date(ms).toISOString().replace(/\.\d{3}Z$/,'Z')
function china(t) {
  const b=iso(time(t)+8*3600000)
  return b.slice(0,10).replace('-','年').replace('-','月')+'日 '+b.slice(11,19)
}
function canonical(v) {
  if(Array.isArray(v)) return v.map(canonical)
  if(v && typeof v==='object') return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]))
  need(typeof v!=='number'||Number.isFinite(v),'NUMBER')
  return v
}
export function digest(value) {
  return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')
}
const short=hex=>[...hex.slice(0,20)].map(n=>'ABCDEFGHIJKLMNOP'[parseInt(n,16)]).join('')
function renderNote(t,plan,code) {
  const confirmation='同意范围码 '+code+'，限三项只读任务和一次同范围复测，总价 '+yuan(t.priceFen)+' 元。'
  const lines=['# 发布验收范围确认单','','范围码 '+code+' · 北京时间',
    '目标为本委托提交的公开服务。环境为 '+t.platform+' 与 '+t.client+'，使用双方核对的单一只读测试身份。',
    '',...t.tasks.map((task,i)=>{
      const c=plan.cases[i]
      return (i+1)+'. '+task.label+'。输入字段 '+Object.keys(c.args).length+' 个，核对 '+c.expect.length+' 条规则。'
    }),'',
    '每轮按顺序各调用一次，首轮与复测合计最多 6 次业务调用。含握手和清单等请求，每轮最多 '+t.maxHttpPerRound+' 次 HTTP 请求。不启用模型，不写入数据。',
    '单步时限 '+plan.timeoutMs+' 毫秒，每轮预算 '+plan.budgetMs+' 毫秒。总价 '+yuan(t.priceFen)+' 元，含一次复测。外部请求成本上限 '+yuan(t.costCapFen)+' 元，包含在总价内。',
    '首份报告最晚于 '+china(t.deliverBy)+' 交付。首次交付后 7 天内可申请一次同范围复测。授权最迟于 '+china(t.validUntil)+' 到期。',
    '如目标、权限、参数、判据、费用或工具定义有变，重新确认。可凭回执撤销授权。请勿发送账号或凭证。',
    '请核对参数和判据。确认授权后，回执将保留以下记录。','',confirmation]
  const note=lines.join('\n')+'\n'
  return normalize(note)
}

function checkSnapshot(s,plan,m) {
  const error='本机工具快照与范围不一致'
  need(s.format==='mcp-inspect/1'&&s.ok===true&&s.protocol===plan.binding.protocol
    &&object(s.capabilities?.tools)&&Array.isArray(s.tools)&&amount(s.tools.length,1,10000),error)
  const map=new Map()
  for(const tool of s.tools) {
    const {definitionHash,discoveredAt,...raw}=tool
    need(match(raw.name,/^[a-zA-Z0-9_.-]{1,128}$/)&&!map.has(raw.name)&&digest(raw)===definitionHash,error)
    map.set(raw.name,tool)
  }
  const names=[...map.keys()].sort()
  const entries=names.map(name=>[name,map.get(name).definitionHash])
  const catalog={protocol:s.protocol,serverHash:digest(s.server),capabilityHash:digest(s.capabilities),
    instructionHash:digest(s.instructions??null),tools:entries.map(([name,hash])=>({name,hash}))}
  need(digest(catalog)===m.catalogHash&&plan.binding.identityHash===digest({name:s.server.name,version:s.server.version})
    &&plan.binding.namesHash===digest(names)&&plan.binding.definitionsHash===digest(entries),error)
  for(const a of m.approvals){
    const t=map.get(a.tool)
    need(t?.definitionHash===a.definitionHash&&t.annotations?.readOnlyHint===true&&t.annotations.destructiveHint!==true,error)
  }
}

function checkPlan(p,m,t) {
  keys(p,'version endpoint authorizeReadOnly allowedTools timeoutMs budgetMs cases binding')
  keys(p.binding,'protocol identityHash namesHash definitionsHash')
  need(p.version===2&&p.authorizeReadOnly===true&&Array.isArray(p.cases)&&p.cases.length===3
    &&amount(p.timeoutMs,50,120000)&&amount(p.budgetMs,p.timeoutMs,1800000),'需要三项只读 v2 计划')
  need(match(p.endpoint,/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}(?:\/[A-Za-z0-9_-]{1,30}){0,5}\/?$/)
    && !/\.(local|localhost|internal|intranet|home|lan|arpa|private|onion)$/.test(new URL(p.endpoint).hostname),'服务地址格式错误')
  const b=p.binding
  need(match(b.protocol,/^\d{4}-\d\d-\d\d$/)&&[b.identityHash,b.namesHash,b.definitionsHash].every(hash))
  keys(m,'generator catalogHash draftHash reviewHash approvals')
  need(m.generator==='deterministic-schema-rules'&&[m.catalogHash,m.draftHash,m.reviewHash].every(hash)
    && Array.isArray(m.approvals)&&m.approvals.length===3&&Array.isArray(t.tasks)&&t.tasks.length===3)
  need(same(p.allowedTools,[...new Set(p.cases.map(c=>c.tool))].sort())
    && new Set(p.cases.map(c=>c.id)).size===3 && new Set(p.cases.map(c=>digest([c.tool,c.args,c.expect]))).size===3)
  p.cases.forEach((c,i)=>{
    const a=m.approvals[i],task=t.tasks[i]
    keys(c,'tool args expect id')
    keys(a,'id category focus classification definitionHash expectedSourceHash')
    keys(task,'id label')
    need(match(task.label,/^[\p{Script=Han}，、（）]{4,28}$/u)&&match(c.id,/^C\d{3,5}$/)&&task.id===c.id&&a.id===c.id
      &&match(c.tool,/^[a-zA-Z0-9_.-]{1,128}$/)&&object(c.args)&&Array.isArray(c.expect)
      &&amount(c.expect.length,1,30)&&c.expect.every(r=>object(r)&&typeof r.path==='string'))
    need(a.classification==='READ_ONLY_HINT'&&hash(a.expectedSourceHash)&&hash(a.definitionHash)
      &&match(a.focus,/^[a-z_]{1,30}$/)&&match(a.category,/^[a-z]{1,24}$/))
  })
}

export function verify(bundle,plan,note,id,snapshot,now=Date.now()) {
  keys(bundle,'format issuedAt salt order terms manifest')
  const {issuedAt,salt,order,terms:t,manifest:m}=bundle
  need(bundle.format==='scope-review/1'&&match(salt,/^[0-9a-f]{32}$/)&&match(id,/^[0-9A-F]{12}$/),'请使用门户中的十二位委托编号')
  keys(order,'clients platforms created_at expires_at')
  keys(t,'client platform identityRef priceFen costCapFen requestCostFen maxHttpPerRound maxToolCalls maxModelCalls deliverBy validUntil tasks')
  for(const [list,v,choices] of [[order.clients,t.client,['Codex CLI','Claude Code','Pi','WorkBuddy Code CLI']],
    [order.platforms,t.platform,['macOS','Linux','Windows']]]) {
    need(Array.isArray(list)&&list.includes(v)&&list.every(x=>choices.includes(x))&&new Set(list).size===list.length,'委托环境异常')
  }
  checkPlan(plan,m,t)
  need(match(t.identityRef,/^ID-[A-Z0-9]{6,16}$/)&&amount(t.priceFen,29900)&&amount(t.maxHttpPerRound,6,312)
    &&t.maxToolCalls===6&&t.maxModelCalls===0&&amount(t.costCapFen)&&amount(t.requestCostFen)
    &&t.requestCostFen*t.maxHttpPerRound*2<=t.costCapFen&&t.costCapFen<=t.priceFen,'身份、报价或限额异常')
  const issued=time(issuedAt),created=time(order.created_at),expires=time(order.expires_at)
  const deliver=time(t.deliverBy),valid=time(t.validUntil)
  need(created<=issued&&issued<=now&&now+plan.budgetMs<deliver&&deliver+day*7<=valid&&valid<=expires
    &&expires-created<=day*30,'请检查本机时钟、首轮排期和有效期')
  const manifest={...m,format:'mcp-design-manifest/1',protocol:plan.binding.protocol,bindingHash:digest(plan.binding),
    planHash:digest(plan),authorizeReadOnly:true,approvals:m.approvals.map((a,i)=>({...a,tool:plan.cases[i].tool}))}
  const scopeHash=digest({scope:{...order,id,authorized:true,endpoint:plan.endpoint},terms:{...t,orderId:id},plan,manifest})
  const code=short(digest({format:'customer-scope/1',issuedAt,salt,scopeHash}))
  need(normalize(note)===renderNote(t,plan,code),'门户确认单与本机计划、委托编号或交接文件不一致')
  if(snapshot!==undefined) checkSnapshot(snapshot,plan,manifest)
  return {code,scopeHash,manifest}
}

// Render untrusted local JSON as inert fenced text and expose invisible controls.
const show=x=>JSON.stringify(x,null,2).replace(/[\u0060\u007f-\u009f\u2028\u2029\p{Cf}]/gu,
  ch=>ch.split('').map(u=>'\\u'+u.charCodeAt(0).toString(16).padStart(4,'0')).join(''))
export function review(bundle,plan,note,id,snapshot,now) {
  const {code,manifest}=verify(bundle,plan,note,id,snapshot,now)
  const t=bundle.terms
  const lines=['# 本机范围核对单','','门户确认单与本机计划一致。未授权、未发起请求。','',
    '委托 '+id+' · 范围码 '+code,'','目标 `'+plan.endpoint+'`',
    '','本次仅限 '+t.platform+' / '+t.client+'，协议 '+plan.binding.protocol+'，只读身份代号 '+t.identityRef+'。',
    '','## 时间与费用（北京时间）','',
    '- 出单 '+china(bundle.issuedAt)+'。另行明确授权后方可开始。首份报告最迟 '+china(t.deliverBy)+' 交付。',
    '- 首次交付后 7 天内可申请一次同范围复测。授权截止 '+china(t.validUntil)+'，委托到期 '+china(bundle.order.expires_at)+'。',
    '- 总价 ¥'+yuan(t.priceFen)+'，含复测。外部请求费用按每次 ¥'+yuan(t.requestCostFen)+' 计入预算，合计上限 ¥'+yuan(t.costCapFen)+'，已含在总价内。',
    '- 每轮按顺序各调用一次，共两轮最多 6 次业务调用。每轮至多 '+t.maxHttpPerRound+' 次 HTTP 请求，模型调用 0 次。',
    '- 单步 '+plan.timeoutMs+' 毫秒，每轮 '+plan.budgetMs+' 毫秒。','',
    '## 逐项核对','','请按顺序核对工具、参数和全部判据。路径 $ 指根值，* 匹配非空数组的每一项。']
  plan.cases.forEach((c,i)=>lines.push('','### '+(i+1)+' · '+t.tasks[i].label+'（'+c.id+'）','','工具 `'+c.tool+'`',
    '','参数','','```json',show(c.args),'```','','通过判据','','```json',show(c.expect),'```',
    '','定义摘要 `'+manifest.approvals[i].definitionHash+'`'))
  lines.push('','## 核对边界','','计划 SHA-256 `'+manifest.planHash+'`','',
    snapshot?'已重算本机快照中的服务身份、能力、说明及工具定义摘要。':'未提供本机快照，仅核对计划中的绑定摘要。',
    '','范围码用于比对内容。请从可信门户独立取得确认单，并核实身份权限、真实服务行为、判据依据、报价和当前授权状态。只读标记来自服务声明。程序没有查询线上状态，也没有验证签发人身份。',
    '','本页含实际参数和判据，请私密保管。任何变更请重新核对。')
  return lines.join('\n')+'\n'
}
function main([bundle,plan,note,id,...args]) {
  if(!bundle||bundle==='--help') return console.log('node review.mjs share.json plan.json portal.md ORDER_ID [--snapshot snapshot.json] [--out private.md]')
  need(id,'用 --help 查看用法')
  const options=new Map()
  while(args.length){
    const key=args.shift()
    need(['--snapshot','--out'].includes(key)&&!options.has(key)&&args.length,'选项错误')
    options.set(key,args.shift())
  }
  const load=file=>parse(read(file))
  const md=review(load(bundle),load(plan),read(note),id,options.has('--snapshot')?load(options.get('--snapshot')):undefined)
  if(options.has('--out')) writeFileSync(options.get('--out'),md,{flag:'wx',mode:0o600})
  else process.stdout.write(md)
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  try {main(process.argv.slice(2))} catch(e) {
    console.error(e instanceof Invalid?e.message:'读取、解析或写入失败。请检查文件与输出路径，已有文件不会覆盖。')
    process.exitCode=1
  }
}
