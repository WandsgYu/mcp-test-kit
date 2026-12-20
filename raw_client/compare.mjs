// No Node imports. Inputs are parsed JSON values. Only bounded, controlled fields leave this module.
const checked=new WeakSet()
const versions=['2025-11-25','2025-06-18','2025-03-26','2024-11-05']
function need(condition,code='INVALID_REPORT') {
  if(!condition)throw Object.assign(new Error(code),{code})
}
const integer=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max
const match=(value,re)=>typeof value==='string'&&re.test(value)
const sum=(rows,fn)=>rows.reduce((n,x)=>n+Number(fn(x)),0)
function freeze(value) {
  if(value!==null&&typeof value==='object') {
    Object.values(value).forEach(freeze)
    Object.freeze(value)
  }
  return value
}
function assessment(data,side) {
  const code=data?.code
  if(code==='OK'||code==='ASSERTION') {
    const failed=data.failed
    need(Array.isArray(failed)&&failed.length<=30&&failed.every((n,i)=>integer(n,1,30)&&(!i||n>failed[i-1])))
    need((code==='OK')===(failed.length===0))
    return {code,failed:[...failed]}
  }
  need((code==='AMBIGUOUS_TEXT'||side==='client'&&['NO_TEXT','CLIENT_FORMAT'].includes(code))&&data.failed===undefined)
  return {code}
}
function result(row,i) {
  need(row?.case===i+1&&typeof row.visible==='boolean'&&row.attempted===row.visible)
  if(!row.visible) {
    need(row.code==='NOT_VISIBLE'&&row.server===undefined&&row.client===undefined&&row.source===undefined&&row.callMs===undefined)
    return {visible:false,code:'NOT_VISIBLE'}
  }
  const server=assessment(row.server,'server'),client=assessment(row.client,'client')
  need(server.code==='AMBIGUOUS_TEXT'?row.source===undefined:['structuredContent','text'].includes(row.source))
  const code=server.code==='OK'?client.code:'SERVER_'+server.code
  need(row.code===code&&integer(row.callMs,0,86400000))
  return {visible:true,code,server,client,callMs:row.callMs,...(row.source?{source:row.source}:{})}
}
function inspect(r) {
  need(r?.format==='mcp-local-client/1'&&r.driver==='scripted'&&['pi','workbuddy'].includes(r.client))
  need(r.completed===true&&r.error===undefined,'INCOMPLETE')
  need(match(r.planHash,/^[0-9a-f]{64}$/)&&versions.includes(r.protocol),'BINDING_REQUIRED')
  need(match(r.version,/^\d{1,4}\.\d{1,4}\.\d{1,4}$/)&&r.os==='darwin'&&['arm64','x64'].includes(r.arch))
  need(match(r.release,/^\d{1,4}\.\d{1,4}\.\d{1,4}$/)&&match(r.node,/^v24\.\d{1,4}\.\d{1,4}$/))
  need(match(r.startedAt,/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/)&&Number.isFinite(Date.parse(r.startedAt))&&new Date(r.startedAt).toISOString()===r.startedAt)
  need(Array.isArray(r.results)&&integer(r.results.length,1,30)&&integer(r.durationMs,0,86400000))
  const rows=Array.from(r.results,result)
  const calls=sum(rows,x=>x.visible),passed=sum(rows,x=>x.code==='OK')
  need(r.ok===(passed===rows.length))
  need(Array.isArray(r.scans)&&r.scans.length===calls+1)
  const tools=r.scans[0]?.tools
  need(integer(tools,1,10000))
  for(const scan of r.scans)need(scan?.code==='OK'&&scan.tools===tools&&integer(scan.pages,1,100))
  need(integer(r.clientPages,1,r.scans[0].pages)&&r.requests===2+calls+sum(r.scans,x=>x.pages))
  need(r.warning===undefined||r.warning==='SESSION_CLOSE')
  const {client,version,node,arch,release,clientPages,startedAt,requests,durationMs}=r
  return {rows,stats:{client,version,node,arch,release,startedAt,clientPages,catalogPages:r.scans[0].pages,tools,
    calls,passed,hidden:rows.length-calls,requests,durationMs,sessionCloseWarning:!!r.warning}}
}
function classify(a,b) {
  const signals=[]
  if(a.visible!==b.visible)signals.push('VISIBILITY_DIFF')
  if(!a.visible&&!b.visible)signals.push('BOTH_HIDDEN')
  const sides=[a,b].filter(x=>x.visible)
  if(sides.some(x=>x.server.code==='ASSERTION'))signals.push('SERVER_ASSERTION')
  if(sides.some(x=>x.client.code==='ASSERTION'))signals.push('CLIENT_ASSERTION')
  if(sides.some(x=>x.server.code==='AMBIGUOUS_TEXT'||!['OK','ASSERTION'].includes(x.client.code)))signals.push('FORMAT')
  if(sides.some(x=>x.server.code==='OK'&&x.client.code!=='OK'))signals.push('RETURN_PATH')
  if(a.visible&&b.visible&&JSON.stringify(a.server)!==JSON.stringify(b.server))signals.push('SERVER_DIFF')
  if(a.visible&&b.visible&&JSON.stringify(a.client)!==JSON.stringify(b.client))signals.push('CLIENT_DIFF')
  return signals
}
export function compare(reports) {
  need(Array.isArray(reports)&&reports.length===2,'PAIR_REQUIRED')
  const pair=Array.from(reports,inspect)
  need(pair[0].stats.client!==pair[1].stats.client,'DISTINCT_CLIENTS')
  const {planHash,protocol}=reports[0]
  need(planHash===reports[1].planHash,'PLAN_MISMATCH')
  need(protocol===reports[1].protocol,'PROTOCOL_MISMATCH')
  const [pi,wb]=pair[0].stats.client==='pi'?pair:pair.reverse()
  need(pi.rows.length===wb.rows.length&&pi.stats.tools===wb.stats.tools,'CATALOG_OR_CASE_COUNT')
  const cases=pi.rows.map((a,i)=>{
    const b=wb.rows[i]
    return {case:i+1,pi:a,workbuddy:b,signals:classify(a,b)}
  })
  const count=key=>sum(cases,x=>x.signals.includes(key))
  const summary={total:cases.length,bothPassed:sum(cases,x=>x.signals.length===0),
    visibilityDifferences:count('VISIBILITY_DIFF'),bothHidden:count('BOTH_HIDDEN'),
    serverFailures:count('SERVER_ASSERTION'),clientFailures:count('CLIENT_ASSERTION'),formatIssues:count('FORMAT')}
  const output=freeze({format:'mcp-local-comparison/1',planHash,protocol,summary,clients:[pi.stats,wb.stats],cases})
  checked.add(output)
  return output
}

const tips={
  VISIBILITY_DIFF:['仅一端列出工具。对照读取页数、名称转换和暴露设置。','Only one client declared the tool. Check page counts, name mapping and exposure settings.'],
  BOTH_HIDDEN:['两端均未列出工具。检查目录与授权列表，再复测。','Neither client declared the tool. Inspect the catalog and allowlist before rerunning.'],
  SERVER_ASSERTION:['服务结果未通过。按序号检查计划判据与测试数据。','A server result failed. Check the numbered assertions against the fixture.'],
  CLIENT_ASSERTION:['客户端回传内容未通过。对照相同序号的服务结果。','A client return failed. Compare the corresponding server assertions.'],
  FORMAT:['缺少可独立判定的单一文本结果。核对错误消息和内容块格式。','A single result could not be evaluated. Inspect error messages and content blocks.'],
  RETURN_PATH:['服务结果通过、回传未通过。核对结构化内容、文本和客户端转换。','The server passed but the client return did not. Check structured data, text and client transformations.'],
  SERVER_DIFF:['两次服务侧判定不同。固定数据版本、身份和时间窗口复测。','Server assessments differ. Repeat with a fixed data version, identity and time window.'],
  CLIENT_DIFF:['两端回传判定不同。逐项核查文本解析和输出契约。','Client assessments differ. Check text parsing and output contracts.']
}
export function markdown(output,lang='zh') {
  need(checked.has(output),'COMPARE_FIRST')
  need(['zh','en'].includes(lang),'LANGUAGE')
  const t=(zh,en)=>lang==='zh'?zh:en
  const {summary:s,clients,cases}=output
  const lines=['# '+t('同计划客户端验收','Client checks on one plan'),'',
    t('计划摘要 ','Plan SHA-256 ')+output.planHash,'',t('上游协议 ','Upstream protocol ')+output.protocol,'',
    t('两端通过 '+s.bothPassed+' / '+s.total+' 项。可见性差异 '+s.visibilityDifferences+' 项，服务断言失败 '+s.serverFailures+' 项，回传断言失败 '+s.clientFailures+' 项，格式问题 '+s.formatIssues+' 项。各类可重叠。',
      'Both passed '+s.bothPassed+' / '+s.total+' cases. Visibility differences '+s.visibilityDifferences+', server failures '+s.serverFailures+', client failures '+s.clientFailures+', format issues '+s.formatIssues+'. Categories may overlap.'),'',
    t('| 客户端 | 启动时间 UTC | 读取页 / 目录页 | 调用 | 通过 | 总耗时 ms |','| Client | Start UTC | Pages read / available | Calls | Passed | Total ms |'),
    '| --- | --- | --- | --- | --- | --- |']
  for(const x of clients)lines.push('| '+(x.client==='pi'?'Pi':'WorkBuddy Code CLI')+' '+x.version+' | '+x.startedAt+' | '+x.clientPages+' / '+x.catalogPages+' | '+x.calls+' | '+x.passed+' | '+x.durationMs+' |')
  lines.push('',t('各客户端按服务结果、客户端回传分列。括号内是计划中从 1 起算的失败断言序号。','Server and client-return checks are separate. Numbers in parentheses refer to failed assertions, starting at 1.'),'',
    t('| 用例 | Pi 服务 | Pi 回传 | WorkBuddy 服务 | WorkBuddy 回传 |','| Case | Pi server | Pi return | WorkBuddy server | WorkBuddy return |'),
    '| --- | --- | --- | --- | --- |')
  const cell=x=>x.code+(x.failed?.length?' ('+x.failed.join(', ')+')':'')
  const columns=x=>x.visible?[cell(x.server),cell(x.client)]:[t('未调用','No call'),t('工具不可见','Tool hidden')]
  for(const x of cases)lines.push('| '+[x.case,...columns(x.pi),...columns(x.workbuddy)].join(' | ')+' |')
  lines.push('','## '+t('复测建议','Follow-up checks'),'')
  for(const [key,pair] of Object.entries(tips)) {
    const ids=cases.filter(x=>x.signals.includes(key)).map(x=>x.case)
    if(ids.length)lines.push('- '+t('用例 ',ids.length===1?'Case ':'Cases ')+ids.join(', ')+' · '+t(...pair))
  }
  if(s.bothPassed===s.total)lines.push(t('保留本轮基线，升级后复跑同一计划。','Keep this baseline and repeat the plan after an upgrade.'))
  if(clients.some(x=>x.sessionCloseWarning))lines.push(t('- 检查服务端会话清理。','- Check server session cleanup.'))
  lines.push('',t('固定脚本驱动真实 CLI。耗时含隔离环境启动。摘要用于对齐输入，报告来源需独立核对。','A fixed script drove the CLIs. Times include isolated startup. The digest aligns inputs. Verify report provenance independently.'),'')
  return lines.join('\n')
}
