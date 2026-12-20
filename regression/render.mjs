const labels={UNAVAILABLE:'无业务结论',PERSISTENT_FAILURE:'持续失败',RECOVERED:'最近恢复',FIRST_REGRESSION:'首次回归',
  RECURRENT_FAILURE:'再次失败',FAIL_WITHOUT_BASELINE:'失败，无相邻基线',PASS_WITHOUT_BASELINE:'通过，无相邻基线',PASS:'通过'}
const time=x=>x??'—'
const latency=t=>[t.n,t.timeouts,time(t.min),time(t.median),time(t.p95),time(t.max)]
const line=values=>'| '+values.join(' | ')+' |'
const metrics=['样本 n','超时','最短','中位','P95','最长']
const header=fields=>[line(fields),line(fields.map(()=> '---'))]
export function markdown(report) {
  const lines=['# MCP 业务回归趋势','',
    report.groups.length+' 份计划，'+report.runs+' 次独立运行，已排除 '+report.duplicates+' 份重复记录。','',
    '运行按开始时间排序，时间采用 UTC，耗时单位为毫秒。C01 对应原报告 results 的第 1 项，工具按首次出现编号。同一计划内编号保持一致。','']
  for(const p of report.groups) {
    const t=p.totals
    lines.push('## '+p.id+' · 计划摘要 '+p.planRef,'',
      p.history.length+' 次运行，'+p.cases.length+' 项用例，'+p.versions.length+' 组可识别的定义版本。未完成运行 '+t.incompleteRuns+' 次。','',
      '最近一轮中，持续失败 '+t.persistent+' 项，首次回归 '+t.firstRegressionNow+' 项，恢复 '+t.recoveredNow+' 项，缺少业务结论 '+t.unavailableNow+' 项。历史中出现间歇性失败 '+t.intermittent+' 项。','',
      '### 运行记录','',...header(['运行','开始时间','版本','通过','失败','受阻','错误','超时']))
    for(const r of p.history) lines.push(line([r.run,r.at,r.version??'—',r.counts.PASS,r.counts.FAIL,r.counts.BLOCKED,r.counts.ERROR,r.latencyMs.timeouts]))
    lines.push('','### 用例变化','',...header(['用例','工具','最近状态','首次回归','全部回归','全部恢复','间歇性失败','连续失败次数','通过','失败','受阻','错误']))
    for(const c of p.cases) lines.push(line([c.id,c.tool,labels[c.state],c.firstRegression??'—',c.regressions.join('、')||'—',c.recoveries.join('、')||'—',
      c.intermittent?'有':'—',c.consecutiveFailures,c.counts.PASS,c.counts.FAIL,c.counts.BLOCKED,c.counts.ERROR]))
    if (p.versions.length) {
      lines.push('','### 定义版本与耗时','',...header(['版本','MCP 协议','运行','通过','失败',...metrics]))
      for(const v of p.versions) lines.push(line([v.version,v.protocol,v.runs.join('、'),v.counts.PASS,v.counts.FAIL,...latency(v.latencyMs)]))
      lines.push('','### 每项用例在各版本的分布','',...header(['用例','版本','该组末次状态','通过','失败','受阻','错误',...metrics]))
      for(const c of p.cases) for(const v of c.byVersion) lines.push(line([c.id,v.version,labels[v.state],v.counts.PASS,v.counts.FAIL,v.counts.BLOCKED,v.counts.ERROR,...latency(v.latencyMs)]))
    }
    lines.push('')
  }
  lines.push('## 判读口径','',
    '- 版本按协商协议和本计划实际观察到的工具定义摘要组合分组。原报告未提供服务端发布版本号。缺失定义时该次运行只进入计划维度。',
    '- 首次回归指窗口中首次相邻通过转失败。持续失败要求最近至少两次连续失败。最近恢复指最后一次从失败转通过。受阻、错误或版本分组内的时间断档会中断相邻比较。',
    '- 同一用例在同一协议及工具定义下连续观测到至少两段失败，中间有通过，计为间歇性失败。此标识可与当前状态重叠。记录本身无法确定原因。',
    '- 每条 PASS 或 FAIL 响应计为一次耗时样本，超时另计。受阻和执行错误不参与耗时分布。中位数对偶数样本取中间两值平均。P95 用最近秩法，少于 20 条时省略。跨用例分布受工具组合影响。','')
  return lines.join('\n')
}
