import { isDeepStrictEqual as equal } from 'node:util'
import { fingerprint, versions } from '../engine/probe.mjs'

export class PlanError extends Error {}
function requireValid(condition,message) {
  if (!condition) throw new PlanError(message)
}
export const object = x => !!x && typeof x === 'object' && !Array.isArray(x)
const identifier = x => typeof x === 'string' && /^[a-zA-Z0-9_.-]{1,128}$/.test(x)
const keys = (x,valid) => object(x) && Object.keys(x).every(k => valid.includes(k))
const between = (x,min,max) => Number.isSafeInteger(x) && x >= min && x <= max
const writeVerb = /(?:^|[_.-])(delete|remove|send|publish|create|insert|update|write|modify|edit|pay|charge|transfer|purchase|submit|execute|run|drop|destroy|cancel|set|append|upload|post|put|patch|commit|reset|deploy)(?:$|[_.-])/i
function safeReadName(name) {
  return identifier(name) && !writeVerb.test(name.replace(/([a-z])([A-Z])/g,'$1_$2'))
}
function validRule(rule) {
  if (!keys(rule,['path','equals','min','max','length','contains','type'])) return false
  if (typeof rule.path !== 'string' || rule.path.length > 256 || rule.path.split('.').length > 24) return false
  if (rule.path !== '$' && !rule.path.split('.').every(k => /^[\p{L}\p{N}_-]+$/u.test(k) || k === '*')) return false
  if (Object.keys(rule).length === 1) return false
  if ('type' in rule && !['string','number','boolean','object','array','null','integer'].includes(rule.type)) return false
  if ('length' in rule && !between(rule.length,0,1e6)) return false
  if ('contains' in rule && (typeof rule.contains !== 'string' || !rule.contains.length)) return false
  if ('min' in rule && !Number.isFinite(rule.min)) return false
  if ('max' in rule && !Number.isFinite(rule.max)) return false
  return !(rule.min > rule.max)
}
export function validate(plan) {
  const fields=['version','endpoint','authorizeReadOnly','allowedTools','timeoutMs','budgetMs','cases']
  if (plan?.version === 2) {
    fields.push('binding')
    const hashes=['identityHash','namesHash','definitionsHash']
    const b=plan.binding
    requireValid(keys(b,['protocol',...hashes]) && versions.includes(b.protocol)
      && hashes.every(key=>typeof b[key]==='string' && /^[a-f0-9]{64}$/.test(b[key])),
      'Version 2 plans must include the complete binding produced by design compile.')
  }
  requireValid(keys(plan,fields) && [1,2].includes(plan.version),'Use a supported version 1 or version 2 plan.')
  requireValid(plan.authorizeReadOnly === true,'Explicit read-only authorization required.')
  let endpoint
  try { endpoint = new URL(plan.endpoint) } catch { throw new PlanError('Invalid endpoint.') }
  const local = ['127.0.0.1','localhost','[::1]'].includes(endpoint.hostname)
  requireValid(typeof plan.endpoint === 'string' && !endpoint.username && !endpoint.password && !endpoint.search && !endpoint.hash &&
    (endpoint.protocol === 'https:' || (local && endpoint.protocol === 'http:')),'Use HTTPS or HTTP loopback without embedded credentials, query or fragment.')
  requireValid(between(plan.timeoutMs,50,120000) && between(plan.budgetMs,plan.timeoutMs,1800000),'Invalid timeout or budget.')
  requireValid(Array.isArray(plan.allowedTools) && between(plan.allowedTools.length,1,30) && plan.allowedTools.every(safeReadName) &&
    new Set(plan.allowedTools).size === plan.allowedTools.length,'Use distinct, explicitly reviewed read-only tool names.')
  requireValid(Array.isArray(plan.cases) && between(plan.cases.length,1,30),'Use 1–30 cases.')
  const ids = new Set()
  for (const [i,c] of plan.cases.entries()) {
    const message = 'Review case #' + (i+1) + '.'
    requireValid(keys(c,['id','tool','args','expect','rpcError','toolError']) && identifier(c.id) && !ids.has(c.id) && plan.allowedTools.includes(c.tool) && object(c.args),message)
    ids.add(c.id)
    requireValid(['expect','rpcError','toolError'].filter(k => k in c).length === 1,message)
    if ('rpcError' in c) requireValid(Number.isSafeInteger(c.rpcError),message)
    if ('toolError' in c) requireValid(c.toolError === true,message)
    if ('expect' in c) requireValid(Array.isArray(c.expect) && between(c.expect.length,1,30) && c.expect.every(validRule),message)
  }
  return fingerprint(plan)
}

function kind(value) {
  return value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value
}
function satisfies(value,rule) {
  if ('equals' in rule && !equal(value,rule.equals)) return false
  if ('type' in rule && !(rule.type === 'integer' ? Number.isInteger(value) : kind(value) === rule.type)) return false
  if ('length' in rule && (!Array.isArray(value) || value.length !== rule.length)) return false
  if ('contains' in rule && (typeof value !== 'string' || !value.includes(rule.contains))) return false
  if ('min' in rule || 'max' in rule) return Number.isFinite(value) && !(value < rule.min || value > rule.max)
  return true
}
export function evaluate(data,rule,index) {
  const parts = rule.path === '$' ? [] : rule.path.split('.')
  let count = 0, firstFailed
  function visit(value,offset) {
    if (offset === parts.length) {
      count++
      if (!satisfies(value,rule)) firstFailed = { observedType:kind(value), ...(Array.isArray(value) ? { observedLength:value.length } : {}) }
      return !firstFailed
    }
    const key = parts[offset]
    if (key === '*') {
      if (!Array.isArray(value) || !value.length) { firstFailed = { wildcardEmpty:true }; return false }
      return value.every(item => visit(item,offset+1))
    }
    if (!(object(value) || Array.isArray(value)) || !Object.hasOwn(value,key)) {
      firstFailed = { missingSegment:offset }
      return false
    }
    return visit(value[key],offset+1)
  }
  const ok = visit(data,0)
  return { index,path:rule.path, predicates:Object.keys(rule).filter(k => k !== 'path'),ok, examined:count, ...firstFailed }
}

export function baseline(previous,plan) {
  requireValid(previous?.format === 'mcp-business/1' && previous.planHash === validate(plan) &&
    previous.complete === true && typeof previous.runId === 'string' && /^[0-9a-f-]{36}$/.test(previous.runId) &&
    Array.isArray(previous.results) && previous.results.length === plan.cases.length &&
    previous.results.every((r,i) => r?.id === plan.cases[i].id && ['PASS','FAIL'].includes(r.status) && Number.isFinite(r.ms)),
    'Baseline must be a complete run of this exact plan.')
}
