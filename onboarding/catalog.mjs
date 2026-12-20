import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { diff } from '../engine/diff.mjs'

const types = new Set(['object','string','integer','number','array','boolean','null'])
const numeric = new Set(['minimum','maximum','exclusiveMinimum','exclusiveMaximum','multipleOf','minItems','maxItems','minProperties','maxProperties','minLength','maxLength','minContains','maxContains'])
const single = new Set(['items','contains','additionalProperties','unevaluatedProperties','unevaluatedItems','propertyNames','not','if','then','else'])
const many = new Set(['oneOf','allOf','anyOf','prefixItems'])
const metadata = new Set(['$id','$schema','title','description','examples','example','default','$comment','deprecated','readOnly','writeOnly','externalDocs'])
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const compare = (a,b) => a<b ? -1 : a>b ? 1 : 0
const format = 'mcp-schema-replay/1'
const aliases = {t:'tools',f:'fields',d:'definitions',v:'enumHashes'}

export function requireValid(condition) {
  if (!condition) throw Error('invalid data')
}

class Names {
  constructor(previous, verify = false) {
    this.verify = verify
    this.maps = {}
    if (previous) requireValid(previous.format === 'private-aliases/1')
    for (const [prefix,group] of Object.entries(aliases)) {
      const entries = previous ? previous[group] : []
      requireValid(Array.isArray(entries) && entries.every(x => typeof x==='string') && entries.length===new Set(entries).size)
      this.maps[prefix] = new Map(entries.map((name,i)=>[name,i+1]))
    }
  }
  get(prefix,name) {
    requireValid(typeof name==='string')
    if(this.verify) {
      requireValid(name[0]===prefix && /^[tfdv]_[0-9]{6}$/.test(name))
      return name
    }
    const map = this.maps[prefix]
    const key = prefix==='v' ? createHash('sha256').update(name).digest('hex') : name
    if (!map.has(key)) map.set(key,map.size+1)
    requireValid(map.size<=999999)
    return prefix+'_'+String(map.get(key)).padStart(6,'0')
  }
  export() {
    return {format:'private-aliases/1',...Object.fromEntries(Object.entries(aliases).map(([p,k])=>[k,[...this.maps[p].keys()]]))}
  }
}

function project(tools,names) {
  requireValid(Array.isArray(tools) && tools.length<=10000 && new Set(tools.map(t=>t.name)).size===tools.length)
  const warnings = {omittedConstraints:0}
  const field = key => names.get('f',key)
  function schema(input,depth=0) {
    requireValid(depth<=64)
    if (typeof input==='boolean') return input
    requireValid(object(input))
    const out = {}
    const recurse = item => schema(item,depth+1)
    for (const key of Object.keys(input).sort()) {
      const value=input[key]
      if (metadata.has(key)) continue
      if (key==='type') {
        const ts = Array.isArray(value) ? value : [value]
        requireValid(ts.length && ts.every(t=>types.has(t)))
        out.type = Array.isArray(value) ? [...ts].sort() : value
      } else if (key==='properties' || key==='$defs' || key==='definitions' || key==='dependentSchemas') {
        requireValid(object(value))
        const p = key==='properties' || key==='dependentSchemas' ? 'f' : 'd'
        out[key]=Object.fromEntries(Object.keys(value).sort().map(k=>[names.get(p,k),recurse(value[k])]))
      } else if (key==='$ref' && typeof value==='string' && /^#\/(definitions|\$defs)\/[^/]+$/.test(value)) {
        const [,kind,token] = value.split('/')
        out[key]='#/'+kind+'/'+names.get('d',token.replaceAll('~1','/').replaceAll('~0','~'))
      } else if (key==='required') {
        requireValid(Array.isArray(value))
        out[key]=value.map(field).sort()
      } else if (key==='dependentRequired') {
        requireValid(object(value))
        out[key]=Object.fromEntries(Object.keys(value).sort().map(k=>[field(k),value[k].map(field).sort()]))
      } else if (key==='uniqueItems' && typeof value==='boolean') {
        out[key]=value
      } else if (numeric.has(key) && Number.isFinite(value)) {
        out[key]=value
      } else if (single.has(key) && (object(value)||typeof value==='boolean')) {
        out[key]=recurse(value)
      } else if (many.has(key) && Array.isArray(value)) {
        out[key]=value.map(recurse)
      } else if (key==='enum' || key==='const') {
        const values=key==='const'?[value]:value
        requireValid(Array.isArray(values) && values.length)
        if (values.every(v=>typeof v==='string'||typeof v==='boolean'||v===null)) {
          const mapped = values.map(v=>typeof v==='string'?names.get('v',v):v)
          out[key]=key==='const'?mapped[0]:mapped
        } else warnings.omittedConstraints++
      } else warnings.omittedConstraints++
    }
    return out
  }
  const catalog=[...tools].sort((a,b)=>compare(a.name,b.name)).map(tool=>{
    requireValid(typeof tool.name==='string' && tool.name && tool.inputSchema?.type==='object')
    const mapped={name:names.get('t',tool.name),inputSchema:schema(tool.inputSchema)}
    if(Object.hasOwn(tool,'outputSchema')) {
      requireValid(tool.outputSchema?.type==='object')
      mapped.outputSchema=schema(tool.outputSchema)
    }
    return mapped
  }).sort((a,b)=>compare(a.name,b.name))
  return {tools:catalog,...warnings}
}

function changes(before,after) {
  const snapshot=tools=>({format:'mcp-inspect/1',ok:true,protocol:'simulated',capabilities:{tools:{}},
    tools,resources:[],resourceTemplates:[],prompts:[],durationMs:0})
  const {counts,changes}=diff(snapshot(before.tools),snapshot(after.tools))
  return {counts,changes}
}

const code = data => createHash('sha256').update(JSON.stringify(data)).digest('hex').slice(0,20)

export function pack(first,second,previous) {
  for (const item of [first,second]) requireValid(item?.format==='mcp-inspect/1' && item.ok===true && item.protocol && object(item.capabilities))
  const names=new Names(previous)
  const before=project(first.tools,names)
  const after=project(second.tools,names)
  const share={format,before,after,...changes(before,after)}
  validate(share)
  return {share,local:{...names.export(),bundle:code(share)}}
}

// Rebuild a received package from the allowlist before exposing it to an MCP client.
export function validate(data) {
  for (const page of [data.before,data.after]) {
    requireValid(Number.isSafeInteger(page.omittedConstraints) && page.omittedConstraints>=0)
    const clean=project(page.tools,new Names(null,true))
    requireValid(!clean.omittedConstraints && isDeepStrictEqual({...clean,omittedConstraints:page.omittedConstraints},page))
  }
  requireValid(isDeepStrictEqual(data,{format,before:data.before,after:data.after,...changes(data.before,data.after)}))
}

export function report(data) {
  const lines=['# MCP Schema 离线回放','','Bundle `'+code(data)+'`','',
    '对比两个版本的匿名工具定义。调用结果和业务数据不在回放范围内。','',
    '工具数量 '+data.before.tools.length+' → '+data.after.tools.length+'，省略约束 '+data.before.omittedConstraints+' → '+data.after.omittedConstraints+'。','',
    '破坏性变更 '+data.counts.breaking+'，兼容变更 '+data.counts.compatible+'，需人工检查 '+data.counts.review+'。','']
  for (const change of data.changes) lines.push('- '+change.level+' · `'+change.field+'` · '+change.reason)
  return lines.join('\n')+'\n'
}

export function restore(map,text) {
  new Names(map)
  requireValid(/^[a-f0-9]{20}$/.test(map.bundle) && text.split("\n")[2] === "Bundle `"+map.bundle+"`")
  const clean = s => JSON.stringify(s).replace(/[`<>\u202a-\u202e\u2066-\u2069]/gu,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))
  return text.replace(/\b([tfd])_([0-9]{6})\b/g,(_,p,n)=>{
    const original=map[aliases[p]][Number(n)-1]
    requireValid(typeof original==='string')
    return clean(original)
  })
}
