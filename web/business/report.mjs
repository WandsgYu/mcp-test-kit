import {read,compare} from '../retest/model.mjs'
// Only render the evidence needed for an offline review. No external resources.
const classes=['PASS','FAIL','BLOCKED','ERROR']
const valid=(x,pattern)=>typeof x==='string'&&pattern.test(x)
const ident=/^[a-zA-Z0-9_.-]{1,128}$/
const safeCode=/^(?:OK|ASSERTION|TIMEOUT|CONTENT|TOOL_ERROR|EXPECTED_TOOL_ERROR|AMBIGUOUS_TEXT|CONNECTION|MISSING|READ_ONLY_CONFLICT|EXPECTED_ERROR_ABSENT|CANCELLED|UNSAFE_TOOL|INVALID_ARGUMENTS|INVALID_CATALOG|HTTP_[1-5]\d\d|RPC_-?\d{1,10}|(?:CATALOG|TOOL|PROTOCOL|SERVER|DEFINITION|BINDING)_CHANGED)$/
const code=/^[A-Z0-9_-]{1,52}$/
const number=x=>Number.isFinite(x)&&x>=0&&x<=3600000
const check=x=>{if(!x)throw Error('INVALID_REPORT')}
const esc=text=>String(text).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[ch])
export function reviewEvidence(report){
  const r=report
  check(r?.format==='mcp-business/1'&&valid(r.runId,/^[a-f0-9-]{36}$/)&&valid(r.planHash,/^[a-f0-9]{64}$/))
  check(typeof r.startedAt==='string'&&Number.isFinite(Date.parse(r.startedAt))&&number(r.durationMs))
  check(Array.isArray(r.results)&&r.results.length>0&&r.results.length<=30&&Array.isArray(r.steps)&&r.steps.length<=4096)
  const seen=new Set(),counts=Object.fromEntries(classes.map(c=>[c,0]))
  let calls=0
  for(const step of r.steps){
    check(['initialize','notifications/initialized','tools/list','tools/call','capabilities.tools'].includes(step?.method)&&number(step.ms))
    if(step.method==='tools/call')calls++
  }
  const rows=r.results.map((x,i)=>{
    check(valid(x?.id,ident)&&!seen.has(x.id)&&valid(x.tool,ident)&&classes.includes(x.status)&&valid(x.code,code)&&number(x.ms))
    seen.add(x.id)
    counts[x.status]++
    const ref=x.step
    const called=Number.isSafeInteger(ref)&&r.steps[ref]?.method==='tools/call'&&r.steps[ref].caseId===x.id
    if(['PASS','FAIL'].includes(x.status))check(called)
    const assertions=x.assertions??[]
    check(Array.isArray(assertions)&&assertions.length<=30)
    const fields=assertions.map(a=>{
      check(valid(a?.path,/^[\p{L}\p{N}_.*$-]{1,256}$/u)&&typeof a.ok==='boolean')
      return {path:a.path,ok:a.ok}
    })
    if(x.status==='PASS')check(fields.every(f=>f.ok))
    return {id:x.id,tool:x.tool,status:x.status,code:x.code,ms:x.ms,fields,changed:x.definitionChanged===true,ref:called?ref:null,i}
  })
  check(classes.every(c=>counts[c]===r.counts?.[c])&&calls===r.calls)
  check(typeof r.complete==='boolean'&&r.ok===(r.complete&&counts.PASS===rows.length))
  if(r.complete)check(!counts.BLOCKED&&!counts.ERROR)
  const protocol=valid(r.protocol,/^\d{4}-\d{2}-\d{2}$/)?r.protocol:'—'
  return {rows,counts,protocol,started:new Date(r.startedAt).toISOString(),calls}
}

function remedy(code,t){
  if(code==='ASSERTION')return t('对照计划中的字段路径和预期，检查单位、数值类型及数组顺序。','Compare field paths and expectations. Check units, types and array order.')
  if(code==='TIMEOUT')return t('核对服务端处理耗时和代理刷新时间，再用原时限复测。','Check processing latency and proxy flushing, then rerun at the original timeout.')
  if(code==='TOOL_ERROR')return t('工具返回错误标记。核对参数校验、测试身份和上游返回。','The tool flagged an error. Review argument validation, identity and upstream results.')
  if(code.endsWith('_CHANGED'))return t('重新读取完整工具目录，比较版本和定义。审核新计划后再执行。','Read the complete catalog again and review the changed version or schema before approving another plan.')
  if(['HTTP_401','HTTP_403'].includes(code))return t('核对只读身份和授权范围，更新临时凭证后重试。','Check read-only scopes and refresh temporary credentials.')
  if(['CONTENT','AMBIGUOUS_TEXT'].includes(code))return t('检查 structuredContent、content 文本块和输出定义是否一致。','Check structuredContent, text blocks and output schema for consistency.')
  if(code.startsWith('RPC_'))return t('按照 JSON-RPC 错误码核对请求格式、方法和参数类型。','Check the JSON-RPC code against the method, request and argument types.')
  return t('结合执行记录核对出错步骤与服务端日志。','Compare the failed step with server logs.')
}

export function repair(report,en=false){
  const {rows,started}=reviewEvidence(report)
  const t=(a,b)=>en?b:a
  const lines=['# MCP Server Test · '+t('修复任务','Repair brief'),'',started,'','Run ID: '+report.runId,'','Plan SHA-256: '+report.planHash,'',
    t('请在获批的本地环境中核对计划摘要。只处理下列用例，保留原报告。','Confirm the approved plan digest in your local environment. Work on the listed cases and preserve the original report.'),'']
  for(const r of rows){
    if(r.status==='PASS'&&!r.changed)continue
    lines.push('## '+r.id+' · '+r.tool,'',r.status+' · '+r.code+' · '+r.ms+' ms','',
      'report.json → results['+r.i+']'+(r.ref===null?'':' · steps['+r.ref+']'),'')
    for(const [j,f] of r.fields.entries())if(!f.ok)lines.push('- cases['+r.i+'].expect['+j+'] → '+f.path)
    if(r.status!=='PASS')lines.push('',remedy(r.code,t))
    if(r.changed)lines.push(t('工具定义变化，比较参数、返回类型和说明。','The tool definition changed. Review inputs, return types and description.'))
    lines.push('')
  }
  lines.push(t('## 复测','## Retest'),'',t('确认原服务、测试身份和只读权限，在授权时段运行。修复后的用例应通过，已有通过项不得回归。','Confirm the target, test identity and read-only scope. Rerun during the approved window. Require repaired cases to pass without new regressions.'),'',
    '    node mcptest.mjs run --config mcp-plan.json --out retest')
  if(report.complete)lines.push('    node mcptest.mjs retest report.json retest/report.json --json')
  return lines.join('\n')+'\n'
}
const style=`
*{box-sizing:border-box}body{width:92%;max-width:1020px;margin:32px auto 60px;font:16px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;color:#16191b}
header,section,summary{display:flex;align-items:baseline;gap:1.4em}
header{font-size:1.15em;justify-content:space-between;border-bottom:2px solid;padding-bottom:14px}
header time span{white-space:nowrap}ul{display:flex;flex-wrap:wrap;gap:0 1.5rem;list-style:none;padding:0;margin:.35em 0 .8em}header b:before{content:"∿";color:#db3509;margin-right:.32em;font-weight:800}
h1{font-size:2.5em;line-height:1.15;letter-spacing:-.04em;margin:1em 0 .28em}
h2{font-size:1.4em;margin:1.8em 0 .5em}
small,time,footer{font-size:.88em;color:#53575b}
section{margin:24px 0;border-block:1px solid #484b4e;padding:20px 0;gap:4%;flex-wrap:wrap}
section div{min-width:16%}section strong{display:block;font-size:2.05em;line-height:1.35;font-variant-numeric:tabular-nums}
.PASS{color:#087237}.FAIL,.ERROR,.BLOCKED{color:#b52b08}
summary{display:grid;grid-template-columns:1.2fr 2fr 2fr 1fr;cursor:pointer;padding:12px 0}
summary:hover,details[open] summary{background:#f5f6f7}details{border-bottom:1px solid #ced0d2;break-inside:avoid}
summary>span:first-child:before{content:"+ ";color:#bd350d}details[open] summary>span:first-child:before{content:"− "}
summary time{text-align:right}code{font: .93em/1.45 ui-monospace,monospace}p,span,code,footer{overflow-wrap:anywhere}
details p{margin:.4em 0 .9em}footer{margin-top:3em}li{margin:.25em 0}
@media(max-width:680px){body{font-size:14px}header{display:block}header time{display:block}h1{font-size:2em}summary{grid-template-columns:1fr 1.5fr;gap:.25em .75em}section div{flex:1 0 40%}section{gap:12px}}
@media print{body{width:100%;font-size:10pt;margin:0}details::details-content{content-visibility:visible;display:block}summary>span:first-child:before{display:none}h2{break-after:avoid}}
`
export function html(report,{en=false,anonymous=false,before}={}){
  const {rows,counts,calls,started,protocol}=reviewEvidence(report)
  const t=(a,b)=>en?b:a
  if(before)reviewEvidence(before)
  const diff=before&&compare(read(JSON.stringify(before)),read(JSON.stringify(report)))
  const name=diff?t('业务复测','Retest'):t('只读业务验收','Read-only business checks')
  const toolIds=new Map()
  const line=(r)=>{
    if(!toolIds.has(r.tool))toolIds.set(r.tool,'T'+String(toolIds.size+1).padStart(2,'0'))
    const tool=anonymous?toolIds.get(r.tool):r.tool
    const id=anonymous?'C'+String(r.i+1).padStart(2,'0'):r.id
    const fields=r.fields.map((f,j)=>'<li>'+ (f.ok?'✓ ':'✕ ')+'<code>'+esc(anonymous?'#'+(j+1):f.path)+'</code></li>').join('')
    const ref='results['+r.i+']'+(r.ref===null?'':' · steps['+r.ref+']')
    const note=r.status==='PASS'?'':'<p>'+remedy(r.code,t)+'</p>'
    const old=diff?.rows[r.i]
    const prior=old?old.old+' → ':''
    const tag=anonymous&&!safeCode.test(r.code)?r.status:r.code
    const changed=(old?old.changed:r.changed)?'<p>'+t('工具定义发生变化。','Tool definition changed.')+'</p>':''
    return '<details'+(r.status==='PASS'&&!r.changed&&!old?.changed&&!old?.recovery?'':' open')+'><summary><span>'+esc(id)+'</span><code>'+esc(tool)+'</code><b class="'+r.status+'">'+prior+r.status+'</b><time>'+(r.ref===null?'—':r.ms+' ms')+'</time></summary>'+
      '<p><code>'+tag+' · '+ref+'</code></p>'+(fields?'<ul>'+fields+'</ul>':'')+note+changed+'</details>'
  }
  const stats=[[t('通过','Passed'),counts.PASS+' / '+rows.length],[t('失败','Failed'),counts.FAIL],[t('受阻或异常','Blocked or error'),counts.BLOCKED+counts.ERROR],[t('调用次数','Calls'),calls],[t('总耗时','Duration'),(report.durationMs/1000).toFixed(2)+' s']]
  if(diff)stats.splice(1,2,[t('新增失败','Regressed'),diff.rows.filter(x=>x.regression).length],[t('恢复','Fixed'),diff.rows.filter(x=>x.recovery).length])
  const verdict=report.ok?'PASS':report.complete?'FAIL':'INCOMPLETE'
  return '<!doctype html><html lang="'+t('zh-CN','en')+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; style-src &apos;unsafe-inline&apos;; base-uri &apos;none&apos;; form-action &apos;none&apos;"><title>MCP Server Test · '+name+'</title><style>'+style+'</style></head><body>'+
    '<header><b>MCP Server Test</b><time>'+(diff?'<span>'+diff.before.time+'</span> → ':'')+'<span>'+started+'</span>'+'</time></header><h1>'+name+' · <span class="'+(report.ok?'PASS':'FAIL')+'">'+verdict+'</span></h1>'+
    '<small>'+t('协议直连','Protocol client')+' · Streamable HTTP · '+protocol+(anonymous?t(' · 名称已替换',' · Names replaced'):'')+'</small>'+
    '<section>'+stats.map(([label,value])=>'<div>'+label+'<strong>'+value+'</strong></div>').join('')+'</section>'+
    '<h2>'+t('逐项证据','Case evidence')+'</h2><p>'+t('展开用例查看断言和原始 JSON 位置。','Expand a case for assertions and JSON references.')+'</p>'+
    rows.map(line).join('')+'<footer>'+t('报告保留状态、字段判定和耗时，原始数据由测试方保管。','This report records outcomes and latency. Raw data stays with the operator.')+
    (anonymous?'':'<p>Run ID · '+report.runId+'<br>Plan SHA-256 · '+report.planHash+'</p>')+'</footer></body></html>'
}
