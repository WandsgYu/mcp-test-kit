import { fingerprint, versions } from '../engine/probe.mjs'
import { object } from '../universal/plan.mjs'

export class DesignError extends Error {}
export function requireValid(condition,code) {
  if (!condition) throw new DesignError(code)
}
const dictionary = value => object(value) ? value : {}
const namePattern = /^[a-zA-Z0-9_.-]{1,128}$/
function risk(t) {
  const words = t.name.replace(/([a-z])([A-Z])/g,'$1_$2').toLowerCase().split(/[_.-]/)
  if (t.annotations?.destructiveHint === true || words.some(w => ['delete','destroy','drop','purge','remove','reset'].includes(w))) return 'DESTRUCTIVE'
  if (words.some(w=>['save','write','append','edit','upload','move','rename'].includes(w))) return 'LOCAL_WRITE'
  if (t.annotations?.readOnlyHint === false || words.some(w=>['insert','update','submit','pay','post','execute','send','publish','book','purchase','transfer','create','put','patch','run','deploy','set','modify','cancel','commit','order','buy','charge'].includes(w))) return 'EXTERNAL_WRITE'
  return t.annotations?.readOnlyHint === true ? 'READ_ONLY_HINT' : 'UNKNOWN'
}

export function inspectCatalog(snapshot) {
  requireValid(snapshot?.format === 'mcp-inspect/1' && snapshot.ok === true && versions.includes(snapshot.protocol)
    && object(snapshot.server) && typeof snapshot.server.name === 'string' && typeof snapshot.server.version === 'string'
    && object(snapshot.capabilities?.tools) && Array.isArray(snapshot.tools) && snapshot.tools.length > 0 && snapshot.tools.length <= 10000,
    'INSPECT_REQUIRED')
  const tools = new Map()
  for (const tool of snapshot.tools) {
    const {definitionHash,discoveredAt,...raw} = tool
    requireValid(typeof raw.name === 'string' && namePattern.test(raw.name) && !tools.has(raw.name)
      && raw.inputSchema?.type === 'object' && (!raw.outputSchema || raw.outputSchema.type === 'object'),'INVALID_CATALOG')
    requireValid(definitionHash === fingerprint(raw),'DEFINITION_HASH_MISMATCH')
    tools.set(raw.name,tool)
  }
  const ordered = [...tools.keys()].sort().map(name=>tools.get(name))
  const catalog = { protocol:snapshot.protocol, serverHash:fingerprint(snapshot.server),
    capabilityHash:fingerprint(snapshot.capabilities), instructionHash:fingerprint(snapshot.instructions ?? null),
    tools:ordered.map(t=>({name:t.name,hash:t.definitionHash})) }
  return { tools, ordered, catalog }
}
function inputs(s) {
  const required = Array.isArray(s.required) ? s.required : []
  return Object.entries(dictionary(s.properties)).map(([name,rule])=>{
    const field = { name,required:required.includes(name),type:rule?.type ?? 'unknown' }
    for (const key of ['minimum','maximum','minLength','maxLength','minItems','maxItems']) {
      if (Number.isFinite(rule?.[key])) field[key]=rule[key]
    }
    if (Array.isArray(rule?.enum)) field.enumCount=rule.enum.length
    return field
  })
}
function paths(schema,prefix='',rows=[],depth=0) {
  if (rows.length >= 40 || depth>8) return rows
  if (schema?.type === 'object') {
    for (const [key,child] of Object.entries(dictionary(schema.properties))) {
      if (/^[\p{L}\p{N}_-]+$/u.test(key)) paths(child,prefix ? prefix+'.'+key : key,rows,depth+1)
    }
  } else {
    rows.push({path:prefix || '$',type:schema?.type ?? 'unknown'})
    if (schema?.type === 'array' && schema.items) paths(schema.items,prefix+'.*',rows,depth+1)
  }
  return rows
}
export function draft(snapshot) {
  const {ordered,catalog}=inspectCatalog(snapshot)
  const cases=[]
  let bytes=Buffer.byteLength(JSON.stringify(catalog))
  for (const t of ordered) {
    const fields=inputs(t.inputSchema)
    const outputs=paths(t.outputSchema)
    const classification=risk(t)
    const caseBytes=Buffer.byteLength(JSON.stringify({inputs:fields,outputs}))+512
    function add(category,focus,parameter=null) {
      bytes+=caseBytes
      requireValid(bytes<=12*1024*1024,'DRAFT_LIMIT')
      cases.push({id:'C'+String(cases.length+1).padStart(3,'0'),tool:t.name,category,focus,parameter,
        classification,inputs:fields,outputs,arguments:null,assertions:null})
    }
    add('basic','known_answer')
    for (const field of fields.slice(0,12)) {
      if (field.enumCount>1) add('variation','different_enum',field.name)
      if ('minimum' in field || 'minLength' in field || 'minItems' in field) add('boundary','lower_limit',field.name)
      if ('maximum' in field || 'maxLength' in field || 'maxItems' in field) add('boundary','upper_limit',field.name)
      if (!field.required) add('arguments','omit_optional',field.name)
    }
    if (outputs.some(o=>o.type==='array')) add('business','array_cardinality')
    if (outputs.some(o=>/(^|\.)(unit|currency|date|source)$/i.test(o.path))) add('business','unit_date_source')
    requireValid(cases.length<=10000,'DRAFT_LIMIT')
  }
  return { format:'mcp-design-draft/1', generator:'deterministic-schema-rules', executable:false, catalog, cases }
}
export function select(document,ids) {
  requireValid(document?.format==='mcp-design-draft/1' && document.executable===false && Array.isArray(document.cases),'DRAFT_REQUIRED')
  requireValid(Array.isArray(ids) && ids.length>=1 && ids.length<=30 && new Set(ids).size===ids.length,'SELECT_1_TO_30_UNIQUE_IDS')
  const selected=ids.map(id=>{
    const c=document.cases.find(x=>x.id===id)
    requireValid(c && ['READ_ONLY_HINT','UNKNOWN'].includes(c.classification),'CASE_MISSING_OR_WRITE_RISK')
    return {id,tool:c.tool, args:c.inputs.some(x=>x.required)?null:{}, expect:[], expectedSource:''}
  })
  return {format:'mcp-design-review/1',draftHash:fingerprint(document),authorizeReadOnly:false,allowedTools:[],
    endpoint:'',timeoutMs:10000,budgetMs:180000,selected}
}
const focusLabels={
  known_answer:'用独立标准答案核对核心读数',
  different_enum:'选择另一个有效枚举值',
  lower_limit:'使用允许的最小值或最短长度',
  upper_limit:'使用允许的最大值或最长长度',
  omit_optional:'省略可选字段，核对默认行为',
  array_cardinality:'核对返回数组条数',
  unit_date_source:'核对单位、日期或来源'
}
export function overview(document) {
  const lines=['# MCP 用例草案','','来源为快照与确定性规则。所有业务预期均由审核人填写。','',
    '草案摘要 `'+fingerprint(document)+'`','',
    '| 编号 | 工具 | 类别 | 设计目标 | 风险 |','|---|---|---|---|---|']
  for (const c of document.cases) lines.push('| '+[c.id,'`'+c.tool+'`',c.category,focusLabels[c.focus],c.classification].join(' | ')+' |')
  lines.push('','字段、范围和可选断言路径见 draft.json。用 select 挑选最多 30 条。只读提示需要结合工具真实行为审核。','')
  return lines.join('\n')
}
