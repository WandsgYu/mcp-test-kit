import { isDeepStrictEqual as equal } from 'node:util'

const object = value => !!value && typeof value === 'object' && !Array.isArray(value)
export function schemaOk(s) {
  if (!object(s)) return false
  if (s.type === 'array') return schemaOk(s.items)
  if (s.type !== 'object') return ['string','integer','number','boolean'].includes(s.type)
  return object(s.properties) && Object.values(s.properties).every(schemaOk)
    && Array.isArray(s.required) && s.required.every(key => Object.hasOwn(s.properties, key))
}
export function conforms(v, s) {
  if (!schemaOk(s)) return false
  if (s.enum && !s.enum.includes(v)) return false
  if (s.type === 'array') return Array.isArray(v) && v.every(x => conforms(x, s.items))
  if (s.type === 'object') return object(v) && s.required.every(k => Object.hasOwn(v,k))
    && Object.entries(v).every(([k,x]) => Object.hasOwn(s.properties,k)
      ? conforms(x,s.properties[k]) : s.additionalProperties !== false)
  if (s.type === 'integer') return Number.isInteger(v) && !(v < s.minimum || v > s.maximum)
  return typeof v === s.type && !(s.type === 'string' && v.length < s.minLength)
}

export function analyze(tools) {
  const risks = []
  const descriptions = new Set()
  for (const t of tools) {
    function warn(code, observed, recommendation) {
      risks.push({ tool: t.name, code, observed, recommendation, category: 'USABILITY_RISK' })
    }
    if (!/^[a-z]+(_[a-z]+)+$/.test(t.name)) warn('NAMING', t.name, '采用动词和业务名词组合命名。')
    if ((t.description?.trim().length ?? 0) < 12) warn('DESCRIPTION', t.description, '写明查询对象、参数来源、输出字段和计量单位。')
    if (descriptions.has(t.description)) warn('OVERLAP', t.description, '写清同类工具各自适用的任务。')
    descriptions.add(t.description)
    for (const [key,value] of Object.entries(t.inputSchema?.properties ?? {})) {
      if (!value.description) warn('PARAMETER', key, '补充参数含义和取值范围。')
      if (value.type === 'integer' && (value.minimum == null || value.maximum == null)) warn('RANGE', key, '写明取值上下界。')
    }
    for (const key of ['source','date']) if (!t.outputSchema?.properties?.[key]) warn('CONTEXT', key, '输出数据日期和来源。')
  }
  return { risks, tools: tools.length, descriptionChars: tools.reduce((sum,t) => sum + (t.description?.length ?? 0),0),
    schemaBytes: tools.reduce((sum,t) => sum + Buffer.byteLength(JSON.stringify([t.inputSchema,t.outputSchema])),0) }
}

export function assertions(c, request, response, schema, ms, timeout) {
  const params = request.params, result = response?.result
  const rules = [
    { type:'tool_called', value:c.tool },
    { type:'tool_call_count_lte', value:1 },
    { type:'duration_lte', value:timeout },
    ...(c.expectedError ? [{ type:'rpc_error', value:c.expectedError }] : [
      { type:'no_protocol_error', value:true }, { type:'no_tool_error', value:true },
      { type:'response_not_empty', value:true }, { type:'json_schema_valid', value:true },
      ...Object.entries(c.expect).map(([key,value]) => ({ type:'json_path_equals', key, value }))
    ]),
    ...(c.assertions ?? [])
  ]
  return rules.map(rule => {
    const { type, key, value } = rule
    const actual = {
      tool_called: () => params.name,
      tool_not_called: () => params.name,
      tool_call_count_lte: () => Number(request.method === 'tools/call'),
      duration_lte: () => ms,
      rpc_error: () => response?.error?.code,
      no_protocol_error: () => !!response && response.jsonrpc === '2.0' && response.id === request.id && !response.error,
      no_tool_error: () => !!result && !result.isError,
      response_not_empty: () => !!result?.content?.length,
      json_schema_valid: () => conforms(result?.structuredContent, schema),
      json_path_equals: () => key.split('.').reduce((v,k) => v?.[k],result?.structuredContent),
      tool_argument_equals: () => params.arguments[key],
      tool_argument_exists: () => Object.hasOwn(params.arguments, key),
      response_contains: () => result?.content?.some(x => x.text?.includes(value)) ?? false
    }[type]()
    const ok = type.endsWith('_lte') ? actual <= value : type === 'tool_not_called'
      ? actual !== value : type === 'response_contains' || type === 'tool_argument_exists'
        ? actual === true : equal(actual, value)
    return { ...rule, actual: actual ?? null, ok }
  })
}
