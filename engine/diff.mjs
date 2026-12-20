import { isDeepStrictEqual as same } from 'node:util'
import { redact } from './inspect.mjs'

const union = (a,b) => new Set([...Object.keys(a),...Object.keys(b)])
function compareSchema(a,b,path,record,output) {
  if (same(a,b)) return
  const emit = (severity,field,why) => record(severity,path + '.' + field,why)
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') {
    record(a && !b && output ? 'breaking' : 'review',path,'Schema availability changed.')
    return
  }
  const oldProperties = a.properties ?? {}, newProperties = b.properties ?? {}
  const before = new Set(a.required ?? []), after = new Set(b.required ?? [])
  for (const k of new Set([...before,...after])) {
    if (before.has(k) === after.has(k)) continue
    const breaking = output ? !after.has(k) : after.has(k)
    emit(breaking ? 'breaking' : 'compatible','required.' + k,
      after.has(k) ? 'Field became required.' : 'Field became optional.')
  }
  for (const k of union(oldProperties,newProperties)) {
    if (!Object.hasOwn(oldProperties,k)) {
      const risk = output ? a.additionalProperties === false : after.has(k) && !before.has(k)
      emit(risk ? 'breaking' : 'compatible','properties.' + k,'Field was added.')
    } else if (!Object.hasOwn(newProperties,k)) {
      const risk = output || b.additionalProperties === false
      emit(risk ? 'breaking' : 'review','properties.' + k,'Field declaration was removed.')
    } else compareSchema(oldProperties[k],newProperties[k],path+'.properties.'+k,record,output)
  }
  for (const key of union(a,b)) {
    if (['required','properties'].includes(key) || same(a[key],b[key])) continue
    if (key === 'items') {
      compareSchema(a[key],b[key],path+'.items',record,output)
      continue
    }
    // Requests must still accept old inputs. Results must fit the old contract.
    const [from,to] = output ? [b[key],a[key]] : [a[key],b[key]]
    if (['enum','type'].includes(key)) {
      const values = x => Array.isArray(x) ? x : [x]
      const risky = to !== undefined && (from === undefined || values(from).some(x => !values(to).some(y =>
        same(x,y) || (key === 'type' && x === 'integer' && y === 'number'))))
      emit(risky ? 'breaking' : 'compatible',key,risky ? 'Contract excludes previously supported values.' : 'Value domain remains compatible.')
    } else if (['minimum','maximum','minLength','maxLength','minItems','maxItems'].includes(key)) {
      const risky = to !== undefined && (from === undefined || (key.startsWith('min') ? to > from : to < from))
      emit(risky ? 'breaking' : 'compatible',key,'Validation bound changed.')
    } else if (key === 'additionalProperties' && typeof a[key] !== 'object' && typeof b[key] !== 'object') {
      emit(to === false && from !== false ? 'breaking' : 'compatible',key,'Unknown field policy changed.')
    } else emit('review',key,'Schema metadata or a complex constraint changed.')
  }
}

function index(snapshot, key, field) {
  const entries = snapshot[key]
  if (!Array.isArray(entries)) throw Error('catalog')
  const result = new Map()
  for (const entry of entries) {
    const id = entry[field]
    if (typeof id !== 'string' || !id || result.has(id)) throw Error('catalog')
    result.set(id,entry)
  }
  return result
}
export function diff(before, after) {
  const changes = []
  for (const r of [before,after]) {
    if (r?.format !== 'mcp-inspect/1' || r.ok !== true || !r.capabilities || !r.protocol) throw Error('snapshot')
  }
  function add(level,field,reason) {
    changes.push({ level,field:redact(field),reason })
  }
  if (before.protocol !== after.protocol) add('review','protocol','Negotiated version changed.')
  if (!same(before.server,after.server)) add('review','server','Server identity or version changed.')
  if (before.instructions !== after.instructions) add('review','instructions','Server instructions changed.')
  for (const key of union(before.capabilities,after.capabilities)) {
    const a = before.capabilities[key], b = after.capabilities[key]
    if (same(a,b)) continue
    const level = !Object.hasOwn(after.capabilities,key) ? 'breaking'
      : !Object.hasOwn(before.capabilities,key) ? 'compatible'
      : Object.keys(a ?? {}).some(flag => a[flag] === true && b?.[flag] !== true) ? 'breaking' : 'review'
    add(level,'capabilities.' + key,'Capability declaration changed.')
  }
  for (const [key,id] of [['tools','name'],['resources','uri'],['resourceTemplates','uriTemplate'],['prompts','name']]) {
    const a = index(before,key,id), b = index(after,key,id)
    for (const [name,old] of a) {
      const current = b.get(name)
      const path = key + '.' + name
      if (!current) { add('breaking',path,'Catalog entry removed.'); continue }
      for (const field of union(old,current)) {
        if (['definitionHash','discoveredAt'].includes(field) || same(old[field],current[field])) continue
        if (key === 'tools' && ['inputSchema','outputSchema'].includes(field)) {
          compareSchema(old[field],current[field],path+'.'+field,add,field === 'outputSchema')
        } else add('review',path+'.'+field,'Definition or usage guidance changed.')
      }
    }
    for (const name of b.keys()) if (!a.has(name)) add('compatible',key+'.'+name,'Catalog entry added.')
  }
  const counts = Object.fromEntries(['breaking','review','compatible'].map(k => [k,changes.filter(x => x.level === k).length]))
  return { format:'mcp-diff/1', ok:counts.breaking === 0, counts, changes,
    durationMs:{ before:before.durationMs, after:after.durationMs, delta:after.durationMs-before.durationMs } }
}
