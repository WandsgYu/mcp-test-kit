import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { digest } from './execute.mjs'

const actions = {
  TIMEOUT:'检查响应链路的阻塞等待，保证请求在预算内完成。',
  TOOL_EXECUTION:'恢复完成快照读取，并检查 isError 标记。',
  SCHEMA:'按声明输出数值字段，移除多余的字符串转换。',
  MISSING_DATA:'保留时间窗口首日，按日期升序返回完整记录。',
  UNIT:'按业务口径返回计量单位并检查换算。',
  ASSERTION:'对照断言检查输入参数和输出。'
}
function diagnose(x) {
  if (x.error) return x.error
  const failed = x.checks.filter(c => !c.ok)
  if (failed.some(c => c.type === 'no_tool_error')) return 'TOOL_EXECUTION'
  if (failed.some(c => c.type === 'json_schema_valid')) return 'SCHEMA'
  if (failed.some(c => c.key?.endsWith('.length'))) return 'MISSING_DATA'
  if (failed.some(c => c.key === 'unit')) return 'UNIT'
  return 'ASSERTION'
}
export function summarize(record) {
  const { cases, executions, tools, analysis, run } = record
  const findings = executions.filter(x => x.status !== 'PASS').map(x => {
    const c = cases.find(c => c.id === x.id)
    const code = diagnose(x)
    const mismatch = x.checks.find(v => !v.ok)
    const observed = code === 'TIMEOUT' ? x.ms : code === 'SCHEMA' ? x.response?.result?.structuredContent
      : code === 'TOOL_EXECUTION' ? x.response?.result?.content : x.error ?? mismatch?.actual
    const expected = code === 'SCHEMA' ? tools.find(t => t.name === x.tool)?.outputSchema : mismatch?.value
    return { id:x.id, tool:x.tool, code, severity:'high', args:c.args, observed, expected, assertion:mismatch?.key ?? mismatch?.type, refs:x.refs,
      recommendation:actions[code] ?? actions.ASSERTION }
  })
  for (const risk of analysis.risks) findings.push({
    ...risk, id:'QA-' + risk.tool, severity:'advisory', refs:record.protocol.find(x => x.id === 'P006').evidence,
    expected:'明确参数、用途和返回内容'
  })
  const metrics = {
    tools:tools.length, covered:new Set(executions.map(x => x.tool)).size,
    cases:cases.length, executed:executions.length,
    passed:executions.filter(x => x.status === 'PASS').length,
    failed:executions.filter(x => x.status === 'FAIL').length,
    errors:executions.filter(x => x.status === 'ERROR').length,
    meanObservedMs:executions.length ? +(executions.reduce((n,x) => n+x.ms,0)/executions.length).toFixed(2) : null
  }
  return { report_version:'1.0', ...record, findings, metrics,
    reproduce:'node acceptance/run.mjs ' + run.mode,
    limitations:['合成数据，stdio 直接调用。','Schema 检查限于 Demo 声明的关键字。','耗时包含超时截止前的等待，每项仅采样一次。'] }
}
function tasks(r) {
  return r.findings.flatMap(f => [
    '## ' + f.id + ' · ' + f.tool + ' · ' + f.code,'',
    '- 请求参数 `' + JSON.stringify(f.args ?? 'tools/list') + '`',
    '- 检查项 ' + (f.assertion ?? f.category),
    '- 观察值 `' + JSON.stringify(f.observed) + '`',
    '- 期望值 `' + JSON.stringify(f.expected) + '`',
    '- 证据 ' + f.refs.join(', '),
    '- 建议 ' + f.recommendation,''
  ])
}
function markdown(r) {
  const m = r.metrics
  return ['# 构建任务 MCP 验收 · ' + r.run.mode,'',
    r.run.id + ' · ' + r.run.started + ' · ' + r.environment.os + ' ' + r.environment.architecture + ' · Node ' + r.environment.node,'',
    r.init.serverInfo.name + ' ' + r.init.serverInfo.version + ' · MCP ' + r.init.protocolVersion + ' · ' + r.run.harness,'',
    '通过 ' + m.passed + '/' + m.executed + '，失败 ' + m.failed + '，执行错误 ' + m.errors + '。工具覆盖 ' + m.covered + '/' + m.tools + '。平均请求观察耗时 ' + m.meanObservedMs + ' ms。','',
    '## 工具与设计','',
    r.tools.map(t => '`'+t.name+'`').join('、'),'',
    '工具描述共 ' + r.analysis.descriptionChars + ' 字符，输入与输出定义共 ' + r.analysis.schemaBytes + ' 字节，设计风险 ' + r.analysis.risks.length + ' 项。','',
    '## 协议与运行检查','',
    ...r.protocol.map(x => '- ' + x.id + ' ' + x.name + ' · ' + x.status),'',
    '## 用例','',
    '| 编号 | 任务 | 结果 | ms | 事件 |','|---|---|---|---:|---|',
    ...r.executions.map(x => '| ' + [x.id,r.cases.find(c=>c.id===x.id).prompt,x.status,x.ms,x.refs.join(', ')].join(' | ') + ' |'),'',
    '## 复现与复测','',
    '复现命令 `' + r.reproduce + '`。运行 `node acceptance/run.mjs compare` 比对正常、注入故障和切回正常后的全部用例。','',
    ...r.limitations.map(x => '- '+x),'', ...tasks(r)].join('\n')
}

export async function rebuild(dir) {
  const load = name => readFile(join(dir,name),'utf8')
  const json = await load('record.json')
  if (digest(json) !== await load('record.sha256')) throw Error('Record checksum mismatch')
  const record = JSON.parse(json)
  if (digest(await load('events.jsonl')) !== record.run.eventsHash) throw Error('Event checksum mismatch')
  if (record.executions.length !== record.cases.length) throw Error('Incomplete run')
  const report = summarize(record)
  const fix = ['# MCP 修复任务 · ' + report.run.id,'',
    '复现 `' + report.reproduce + '`。证据见同目录 events.jsonl。','',
    ...tasks(report), report.findings.length ? '复测全部十项用例，检查两页工具目录及协议结果。' : '本次未触发修复项。',''].join('\n')
  for (const [name,data] of Object.entries({ 'report.json':JSON.stringify(report,null,2)+'\n', 'report.md':markdown(report), 'Fix.md':fix })) {
    await writeFile(join(dir,name),data,{ mode:0o600 })
  }
  return report
}
