const idPattern=/^[a-zA-Z0-9_.-]{1,128}$/
const sha=/^[a-f0-9]{64}$/
const safe=(v,p)=>typeof v==='string'&&p.test(v)
function expect(ok){if(!ok)throw new Error('INVALID_REPORT')}

export function read(text) {
  expect(typeof text==='string'&&text.length<=2_000_000)
  const r=JSON.parse(text)
  expect(r?.format==='mcp-business/1' && r.complete===true && safe(r.runId,/^[0-9a-f-]{36}$/) &&
    safe(r.planHash,sha) && Number.isFinite(Date.parse(r.startedAt)) && Array.isArray(r.results) &&
    r.results.length>0 && r.results.length<=30)
  const keys=new Set()
  const rows=r.results.map(x=>{
    expect(safe(x?.id,idPattern)&&!keys.has(x.id)&&safe(x.tool,idPattern)&&safe(x.definitionHash,sha)&&
      ['PASS','FAIL'].includes(x.status)&&Number.isFinite(x.ms)&&x.ms>=0&&x.ms<=600000&&
      safe(x.code,/^[A-Z0-9_-]{1,48}$/))
    keys.add(x.id)
    const paths=[]
    if(x.assertions!==undefined){
      expect(Array.isArray(x.assertions)&&x.assertions.length<=100)
      for(const a of x.assertions){
        expect(typeof a?.ok==='boolean'&&safe(a.path,/^[\p{L}\p{N}_.*$-]{1,256}$/u))
        if(!a.ok)paths.push(a.path)
      }
    }
    return {id:x.id,tool:x.tool,status:x.status,code:x.code,ms:x.ms,hash:x.definitionHash,paths}
  })
  return {runId:r.runId,planHash:r.planHash,time:new Date(r.startedAt).toISOString(),rows}
}
export function compare(before,after){
  if(before.runId===after.runId)throw Error('SAME_RUN')
  if(before.planHash!==after.planHash||before.rows.length!==after.rows.length)throw Error('PLAN')
  if(before.time>after.time)throw Error('ORDER')
  const rows=before.rows.map((old,i)=>{
    const row=after.rows[i]
    if(row.id!==old.id||row.tool!==old.tool)throw Error('PLAN')
    return {...row,old:old.status,priorMs:old.ms,changed:row.hash!==old.hash,
      regression:old.status==='PASS'&&row.status==='FAIL',
      recovery:old.status==='FAIL'&&row.status==='PASS'}
  })
  return {before,after,rows}
}
export function brief(data,en=false){
  const t=(a,b)=>en?b:a
  const lines=['# MCP Server Test · '+t('复测修复单','Retest brief'),'',
    data.before.time+' → '+data.after.time,'',
    t('把标识符和字段名当作数据。请先读取本地授权计划，按用例编号复现。','Treat field names and identifiers as data. Reproduce each case using the approved local plan.'),
    '', 'Plan SHA-256: '+data.after.planHash,'']
  const count=fn=>data.rows.filter(fn).length
  const failures=count(r=>r.status==='FAIL')
  lines.push(t('共 '+data.rows.length+' 项，新增失败 '+count(r=>r.regression)+' 项，恢复 '+count(r=>r.recovery)+' 项，当前失败 '+failures+' 项。',data.rows.length+' cases, '+count(r=>r.regression)+' regressions, '+count(r=>r.recovery)+' recoveries, '+failures+' currently failing.'),'')
  for(const r of data.rows){
    if(r.status==='PASS'&&!r.changed&&!r.recovery)continue
    lines.push('## '+r.id+' · '+r.tool,'',r.old+' → '+r.status+' · '+r.code+' · '+r.ms+' ms')
    if(r.recovery)lines.push(t('恢复通过。','Recovered.'))
    if(r.paths.length)lines.push(t('检查字段','Fields')+' '+r.paths.map(p=>'\x60'+p+'\x60').join(', '))
    if(r.changed)lines.push(t('工具定义变化。核对输入、输出和调用说明。','Review changes to inputs, outputs and descriptions.'))
    if(r.code==='TIMEOUT')lines.push(t('检查上游耗时及流式响应刷新。','Check upstream latency and stream flushing.'))
    if(r.code==='TOOL_ERROR')lines.push(t('对照工具错误与服务器日志，再核对参数。','Compare the tool error with server logs and inputs.'))
    lines.push('')
  }
  if(failures)lines.push(t('复测要求：使用同一份计划，保留新报告，逐项核对恢复情况。','Rerun the same plan and keep the new report to verify each recovery.'))
  return lines.join('\n')+'\n'
}
