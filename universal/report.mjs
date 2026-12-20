import { hints } from '../engine/probe.mjs'
const fixes = {
  PROTOCOL_CHANGED:'Reinspect the endpoint and review the new negotiated protocol before approval.',
  SERVER_CHANGED:'Check the endpoint and server version against the approved snapshot.',
  TOOL_SET_CHANGED:'Compare current and approved catalogs. Review added and removed tools before compiling again.',
  TOOL_DEFINITION_CHANGED:'Compare tool schemas, descriptions and annotations. Reapprove the updated catalog before testing.',
  ASSERTION:'Compare the failing paths with the private plan. Preserve unit, type and array order. Add a regression case for every mismatch.',
  EXPECTED_ERROR_ABSENT:'Check input validation and preserve the documented error contract.',
  READ_ONLY_CONFLICT:'Review the tool implementation and permissions before authorizing a read-only alternative.',
  AMBIGUOUS_TEXT:'Return structuredContent or one JSON text block.',
  BUDGET:'Review the total time budget and preceding requests.',
  TIMEOUT:'Review server latency and cancellation logs before retesting the read-only operation.'
}
export function markdown(r,fix = false) {
  const lines = ['# ' + (fix ? 'MCP repair tasks' : 'MCP business checks') + ' · ' + (r.ok ? 'PASS' : 'FAIL'),'',
    r.runId + ' · ' + r.startedAt + ' · ' + r.durationMs + ' ms','',
    'Plan SHA-256 `' + r.planHash + '`','',
    r.counts.PASS + '/' + r.results.length + ' passed · ' + r.counts.FAIL + ' failed · ' + r.counts.BLOCKED + ' blocked · ' + r.counts.ERROR + ' errors · ' + r.calls + ' calls','']
  for (const p of r.preflight ?? []) lines.push('Catalog check after step '+p.afterStep+' · '+p.tools+' tools · '+p.code,'')
  if (r.baseline) lines.push('Baseline `' + r.baseline + '`','')
  if (fix) lines.push('Use the matching private plan from the project owner. Resolve evidence references against report.json. Do not infer argument values from these identifiers.','')
  else {
    lines.push('| Case | Tool | Status | Code | ms | Baseline | Definition |','|---|---|---|---|---:|---|---|')
    for (const x of r.results) lines.push('| '+[x.id,x.tool,x.status,x.code,x.ms,x.change ?? '—',x.definitionChanged == null ? '—' : x.definitionChanged ? 'changed' : 'same'].join(' | ')+' |')
    lines.push('')
  }
  for (const [i,x] of r.results.entries()) {
    if (x.status === 'PASS') continue
    lines.push('## '+x.id+' · '+x.tool+' · '+x.code,'','Evidence `results['+i+']`'+(x.step == null ? '' : ' and `steps['+x.step+']`'), '')
    for (const a of x.assertions ?? []) if (!a.ok) {
      const actual = a.wildcardEmpty ? 'expected nonempty array' : a.missingSegment !== undefined ? 'missing path segment '+a.missingSegment :
        a.observedLength !== undefined ? 'array length '+a.observedLength : 'observed '+a.observedType
      lines.push('- `cases['+i+'].expect['+a.index+']` · `'+a.path+'` · '+a.predicates.join(', ')+' · '+actual)
    }
    lines.push('',fixes[x.code] ?? hints[x.code] ?? 'Check the server logs and method contract for the recorded status.','')
  }
  if (fix) lines.push('Retest with the same private plan and credential scope. Use this report as a baseline only if complete is true.','')
  for (const warning of r.warnings) lines.push('Warning · ' + warning)
  return lines.join('\n')
}
