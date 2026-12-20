import { isDeepStrictEqual as equal } from 'node:util'
import { bindCatalog } from '../universal/binding.mjs'
import { object, validate } from '../universal/plan.mjs'
import { fingerprint } from '../engine/probe.mjs'
import { draft, requireValid } from './drafts.mjs'

function shape(value,keys) {
  return object(value) && equal(Object.keys(value).sort(),keys.slice().sort())
}
function matches(v,s,depth=0) {
  if (depth>32 || s===false) return false
  if (!object(s)) return true
  if (s.enum && !s.enum.some(item=>equal(item,v))) return false
  if ('const' in s && !equal(s.const,v)) return false
  if (s.type) {
    const types=Array.isArray(s.type)?s.type:[s.type]
    const actual=Array.isArray(v)?'array':v===null?'null':typeof v
    if (!types.includes(actual) && !(Number.isInteger(v) && types.includes('integer'))) return false
  }
  if (object(v)) {
    if ((s.required ?? []).some(k=>!Object.hasOwn(v,k))) return false
    for (const [key,x] of Object.entries(v)) {
      const known=Object.hasOwn(s.properties ?? {},key)
      const child=known?s.properties[key]:s.additionalProperties
      if (!matches(x,child,depth+1)) return false
    }
  }
  if (Array.isArray(v) && (v.length<s.minItems || v.length>s.maxItems || !v.every(x=>matches(x,s.items,depth+1)))) return false
  if (typeof v==='number' && (!Number.isFinite(v) || v<s.minimum || v>s.maximum || v<=s.exclusiveMinimum || v>=s.exclusiveMaximum)) return false
  if (typeof v==='string' && ([...v].length<s.minLength || [...v].length>s.maxLength)) return false
  return true
}

function checkFocus(c,entry,schema) {
  const field=c.parameter
  if (c.focus==='omit_optional') requireValid(!Object.hasOwn(entry.args,field),'OPTIONAL_MUST_BE_OMITTED')
  else if (field!==null) {
    requireValid(Object.hasOwn(entry.args,field),'FOCUS_ARGUMENT_REQUIRED')
    const value=entry.args[field]
    const rule=schema.properties[field]
    const actual=typeof value==='string' ? [...value].length : Array.isArray(value)?value.length:value
    if (c.focus==='lower_limit') requireValid(actual===(rule.minimum ?? rule.minLength ?? rule.minItems),'LOWER_BOUND_REQUIRED')
    if (c.focus==='upper_limit') requireValid(actual===(rule.maximum ?? rule.maxLength ?? rule.maxItems),'UPPER_BOUND_REQUIRED')
  }
  if (c.focus==='array_cardinality') requireValid(entry.expect.some(a=>'length' in a),'ARRAY_LENGTH_REQUIRED')
  if (c.focus==='unit_date_source') requireValid(entry.expect.some(a=>/(^|\.)(unit|currency|date|source)$/i.test(a.path) && ('equals' in a || 'contains' in a)),'CONTEXT_VALUE_REQUIRED')
}

function checkCatalog(snapshot,document) {
  const expected=draft(snapshot)
  const a=document?.catalog, b=expected.catalog
  requireValid(Array.isArray(a?.tools),'DRAFT_REQUIRED')
  const previous=new Set(a.tools.map(t=>t.name)), current=new Set(b.tools.map(t=>t.name))
  requireValid(!b.tools.some(t=>!previous.has(t.name)),'TOOL_ADDED')
  requireValid(!a.tools.some(t=>!current.has(t.name)),'TOOL_REMOVED')
  requireValid(a.serverHash===b.serverHash && a.protocol===b.protocol,'VERSION_OR_SERVER_CHANGED')
  requireValid(a.capabilityHash===b.capabilityHash && a.instructionHash===b.instructionHash,'CAPABILITY_OR_INSTRUCTIONS_CHANGED')
  requireValid(equal(a.tools,b.tools),'TOOL_DEFINITION_CHANGED')
  requireValid(equal(expected,document),'DRAFT_CHANGED')
}
export function compile(snapshot,document,review) {
  checkCatalog(snapshot,document)
  requireValid(shape(review,['format','draftHash','authorizeReadOnly','allowedTools','endpoint','timeoutMs','budgetMs','selected'])
    && review.format==='mcp-design-review/1' && review.draftHash===fingerprint(document),'REVIEW_MISMATCH')
  requireValid(review.authorizeReadOnly===true,'READ_ONLY_APPROVAL_REQUIRED')
  requireValid(Array.isArray(review.selected) && review.selected.length>=1 && review.selected.length<=30,'SELECT_1_TO_30_UNIQUE_IDS')
  const mapping=new Map(document.cases.map(c=>[c.id,c]))
  const tools=new Map(snapshot.tools.map(t=>[t.name,t]))
  const approvals=[]
  const cases=review.selected.map(entry=>{
    requireValid(shape(entry,['id','tool','args','expect','expectedSource']),'INVALID_APPROVAL_FIELDS')
    const c=mapping.get(entry.id)
    requireValid(c && entry.tool===c.tool && ['READ_ONLY_HINT','UNKNOWN'].includes(c.classification),'CASE_MISSING_OR_WRITE_RISK')
    requireValid(typeof entry.expectedSource==='string' && entry.expectedSource.trim().length>0 && entry.expectedSource.length<=256,'EXPECTED_SOURCE_REQUIRED')
    requireValid(object(entry.args) && Array.isArray(entry.expect) && entry.expect.length && entry.expect.every(object)
      && entry.expect.some(a=>['equals','min','max','contains','length'].some(key=>Object.hasOwn(a,key))),'FILL_ARGUMENTS_AND_BUSINESS_ASSERTIONS')
    const tool=tools.get(c.tool)
    requireValid(matches(entry.args,tool.inputSchema),'INPUT_CONSTRAINT')
    checkFocus(c,entry,tool.inputSchema)
    approvals.push({ id:c.id,tool:c.tool,category:c.category,focus:c.focus,classification:c.classification,
      definitionHash:tool.definitionHash,expectedSourceHash:fingerprint(entry.expectedSource) })
    return {id:c.id,tool:c.tool,args:entry.args,expect:entry.expect}
  })
  const selectedTools=[...new Set(cases.map(c=>c.tool))].sort()
  requireValid(Array.isArray(review.allowedTools) && equal([...review.allowedTools].sort(),selectedTools),'ALLOWLIST_MUST_MATCH_SELECTION')
  const binding=bindCatalog(snapshot.protocol,snapshot.server,snapshot.tools.map(t=>[t.name,t.definitionHash]))
  const plan={version:2,binding,endpoint:review.endpoint,authorizeReadOnly:true,allowedTools:selectedTools,timeoutMs:review.timeoutMs,budgetMs:review.budgetMs,cases}
  const planHash=validate(plan)
  requireValid(Buffer.byteLength(JSON.stringify(plan,null,2)+'\n')<=2*1024*1024,'PLAN_TOO_LARGE')
  return {plan,manifest:{format:'mcp-design-manifest/1',generator:document.generator,protocol:snapshot.protocol,
    bindingHash:fingerprint(binding),catalogHash:fingerprint(document.catalog),draftHash:review.draftHash,reviewHash:fingerprint(review),planHash,
    authorizeReadOnly:true,approvals}}
}

export function verify(manifest,report) {
  requireValid(manifest?.format==='mcp-design-manifest/1' && manifest.authorizeReadOnly===true
    && Array.isArray(manifest.approvals) && manifest.approvals.length>0 && report?.format==='mcp-business/1'
    && report.planHash===manifest.planHash && report.protocol===manifest.protocol,'REPORT_PLAN_OR_PROTOCOL_MISMATCH')
  requireValid(report.complete===true && Array.isArray(report.results) && Array.isArray(report.steps),'REPORT_INCOMPLETE')
  if ('bindingHash' in manifest) {
    requireValid(Array.isArray(report.preflight) && report.preflight.length>0 &&
      report.preflight.every(p=>p.code==='OK' && p.observedHash===manifest.bindingHash &&
        p.expectedHash===manifest.bindingHash && report.steps[p.afterStep]?.method==='tools/list'
        && equal(report.steps[p.afterStep]?.preflight,p)),'PREFLIGHT_MISMATCH')
    const lastSession=report.steps.reduce((s,step,i)=>{
      if(step.method==='initialize') return {ready:false,count:s.count}
      if(step.preflight) {
        requireValid(report.preflight[s.count]?.afterStep===i,'PREFLIGHT_MISMATCH')
        return {ready:true,count:s.count+1}
      }
      requireValid(step.method!=='tools/call' || s.ready,'CALL_BEFORE_PREFLIGHT')
      return s
    },{ready:false,count:0})
    requireValid(lastSession.count===report.preflight.length,'PREFLIGHT_MISMATCH')
  }
  const calls=report.steps.filter(x=>x.method==='tools/call')
  const selected=manifest.approvals
  requireValid(calls.length===selected.length && report.calls===selected.length && report.results.length===selected.length,'UNEXPECTED_CALL_COUNT')
  for (const [i,c] of selected.entries()) {
    const result=report.results[i]
    requireValid(result.id===c.id && result.tool===c.tool && calls[i].caseId===c.id && report.steps[result.step]===calls[i],'UNEXPECTED_CASE_OR_TOOL')
    requireValid(result.definitionHash===c.definitionHash,'OBSERVED_DEFINITION_HASH_MISMATCH')
  }
  return {approvedCalls:selected.length, passed:report.results.filter(x=>x.status==='PASS').length}
}
