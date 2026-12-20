// Offline catalog lint. Output contains positional aliases and bounded, controlled facts only.
import {isDeepStrictEqual as equal} from 'node:util'

export class ReviewError extends Error {}
function ensure(ok,code='INVALID_SNAPSHOT') {if(!ok) throw new ReviewError(code)}
const dict=x=>!!x && typeof x==='object' && !Array.isArray(x)
const label=(prefix,i)=>prefix+String(i+1).padStart(2,'0')
const words=x=>x.normalize('NFKC').replace(/([a-z0-9])([A-Z])/g,'$1 $2').toLowerCase().match(/[a-z0-9]+|[\p{Script=Han}]+/gu)??[]
const asText=x=>typeof x==='string'?x.trim():''
const compact=x=>words(x).join('')
const schemaBytes=x=>x===undefined?0:Buffer.byteLength(JSON.stringify(x))
const readTerms=new Set(['get','search','query','fetch','read','find','list','lookup','retrieve'])
const writeTerms=new Set(['create','edit','save','send','delete','update','cancel','publish','write','remove','submit','purchase'])
const noise=new Set(['a','an','the','in','for','by','of','to','and','or','from','with','returns','return','this','tool'])
function terms(text) {
  const tokens=new Set()
  for(const w of words(text.slice(0,2048))) {
    if(noise.has(w))continue
    if(/^\p{Script=Han}/u.test(w)) {
      const series=Array.from(w)
      if(series.length===1)tokens.add(w)
      for(let i=1;i<series.length && tokens.size<256;i++)tokens.add(series[i-1]+series[i])
    } else tokens.add(w)
    if(tokens.size>=256)break
  }
  return tokens
}
function descriptionOverlap(a,b) {
  if(Math.min(a.size,b.size)<4)return 0
  let hit=0
  for(const term of a)if(b.has(term))hit++
  return Math.round(200*hit/(a.size+b.size))
}
function normalizedName(name) {
  const parts=words(name)
  if(readTerms.has(parts[0]))parts[0]='read'
  return parts.filter(w=>!/^(?:new|latest|legacy|old|v\d+|version\d+)$/.test(w)).join(' ')
}
function style(name) {
  if(name.includes('_'))return 'snake'
  if(name.includes('-'))return 'kebab'
  if(/[a-z][A-Z]/.test(name))return 'camel'
  return 'other'
}

function fields(schema,prefix) {
  const result=[]
  function visit(current,depth,trail) {
    ensure(depth<=32,'SCHEMA_DEPTH')
    if(!dict(current))return
    if(dict(current.properties))for(const [key,s] of Object.entries(current.properties)){
      ensure(result.length<1000 && key.length<=512,'FIELD_LIMIT')
      const d=dict(s)?s:{}
      result.push({field:label(prefix,result.length),key,canonical:compact(key),schema:d,depth,
        required:Array.isArray(current.required)&&current.required.includes(key),parent:trail,description:asText(d.description)})
      visit(d,depth+1,trail+'/'+key)
    }
    if(dict(current.items))visit(current.items,depth+1,trail+'/*')
  }
  visit(schema,1,'')
  return result
}

function schemaContradiction(s) {
  for(const [a,b] of [['minimum','maximum'],['minLength','maxLength'],['minItems','maxItems'],['minProperties','maxProperties']]) {
    if(Number.isFinite(s[a])&&Number.isFinite(s[b])&&s[a]>s[b]&&
      (a==='minimum'?['integer','number'].includes(s.type):s.type===({minLength:'string',minItems:'array',minProperties:'object'})[a]))return true
  }
  return false
}
function badDefault(s) {
  if(!Object.hasOwn(s,'default'))return false
  const v=s.default
  if(Array.isArray(s.enum)&&!s.enum.some(item=>equal(item,v)))return true
  if(Object.hasOwn(s,'const')&&!equal(s.const,v))return true
  const kind=Array.isArray(v)?'array':v===null?'null':typeof v
  if(s.type) {
    const types=Array.isArray(s.type)?s.type:[s.type]
    if(!types.includes(kind)&&!(types.includes('integer')&&Number.isInteger(v)))return true
  }
  if(kind==='number')return v<s.minimum || v>s.maximum ||
    Number.isFinite(s.exclusiveMinimum)&&v<=s.exclusiveMinimum || Number.isFinite(s.exclusiveMaximum)&&v>=s.exclusiveMaximum
  if(kind==='string')return [...v].length<s.minLength || [...v].length>s.maxLength
  if(kind==='array')return v.length<s.minItems || v.length>s.maxItems
  return false
}
const timeName=/(date|time|timestamp|createdat|updatedat|startat|endat|日期|时间|时刻)$/i
const timeFormat=/(?:iso.?8601|rfc.?3339|yyyy|utc|epoch|unix|时区|时间戳|毫秒|秒级)/i
const quantity=/(?:price|weight|distance|duration|volume|amount|temperature|revenue|cost|mass|latency|价格|金额|重量|时长|温度|距离)$/i
const unit=/(?:单位|币种|元|吨|千克|毫秒|公斤|摄氏|美元|人民币|公里|米|\b(?:unit|units|currency|usd|cny|eur|kg|km|ms|seconds?|minutes?|tons?)\b|[%℃°])/i
const dateOutput=/(?:date|timestamp|time|asof|updatedat|日期|时间)$/i
const sourceOutput=/(?:source|provider|origin|来源)$/i
const unitOutput=/(?:unit|currency|units|单位|币种)$/i
const pageable=/(?:pagesize|limit|cursor|page|offset|filter|days|startdate|enddate|count|分页|页码|天数|数量|筛选)$/i
const synonym=new Map([['pagesize','limit'],['perpage','limit'],['limit','limit'],['startdate','fromdate'],['fromdate','fromdate'],
  ['enddate','todate'],['todate','todate'],['keyword','query'],['query','query']])

function examine(t,add) {
  const {tool,name,description,inputs,outputs}=t
  const chunks=words(name)
  if(/^(read |)(data|item|info|record|result|thing|object|stuff|value|misc|数据|信息)$/.test(t.normalized)||chunks.length===0)add('GENERIC_NAME')
  if(chunks.length>1 && chunks.every(x=>/^[a-z]{1,3}$/.test(x)) && !readTerms.has(chunks[0]))add('ABBREVIATIONS')
  if(!description)add('NO_DESCRIPTION')
  else if([...description].length<12)add('SHORT_DESCRIPTION')
  else if(!/返回|输出|得到|提供|获得|列出|生成|\b(?:returns?|outputs?|provides?|lists?|retrieves?|produces?|yields?|fetches?)\b/i.test(description))add('OUTPUT_UNCLEAR')
  if(/弃用|废弃|已过期|\b(?:deprecated|obsolete|retired)\b/i.test(description))add('DEPRECATED')
  if(tool.annotations?.readOnlyHint===true &&
     (tool.annotations?.destructiveHint===true || writeTerms.has(chunks[0]) || /^(?:删除|修改|创建|发送|发布|提交|delete|update|send|publish|create)/i.test(description)))add('READ_WRITE_CONFLICT')
  if([...description].length>1000)add('LONG_DESCRIPTION')
  if(t.schemaBytes>16384)add('LARGE_SCHEMA')
  if(inputs.length>20||inputs.some(x=>x.depth>4))add('COMPLEX_INPUT')
  const hasInputUnit=inputs.some(x=>unitOutput.test(x.canonical))
  const seen=new Map()
  for(const row of inputs) {
    const {field,canonical,description:help,schema:s}=row
    if(!help)add('NO_FIELD_DESCRIPTION',field)
    if(!s.type&&!s.$ref&&!s.anyOf&&!s.oneOf&&!s.allOf&&!s.enum&&!Object.hasOwn(s,'const'))add('TYPE_UNCLEAR',field)
    if(row.required && Object.hasOwn(s,'default'))add('REQUIRED_DEFAULT',field)
    if(badDefault(s))add('DEFAULT_CONFLICT',field)
    if(schemaContradiction(s))add('EMPTY_RANGE',field)
    if((s.type==='number'||s.type==='integer') && pageable.test(canonical) && s.maximum===undefined && s.exclusiveMaximum===undefined)add('UNBOUNDED_INPUT',field)
    if(timeName.test(canonical)&&!canonical.endsWith('update')&&!s.format&&!s.pattern&&!timeFormat.test(help))add('TIME_FORMAT',field)
    if(quantity.test(canonical) && !hasInputUnit&&!unit.test(help))add('UNIT_UNCLEAR',field)
    if(s.type==='string' && /(?:mode|status|sortorder|类型|状态|模式)$/i.test(canonical) && !s.enum&&!s.oneOf&&!s.anyOf&&!s.pattern)add('ENUM_UNCLEAR',field)
    if(Array.isArray(s.enum) && s.enum.length>=64)add('LARGE_ENUM',field)
    const key=synonym.get(canonical)
    if(key) {
      const slot=JSON.stringify([row.parent,key])
      if(seen.has(slot))add('SIMILAR_INPUTS',field,{otherField:seen.get(slot)})
      seen.set(slot,field)
    }
  }
  if(!tool.outputSchema)add('NO_OUTPUT_SCHEMA')
  else if(!outputs.length)add('OPAQUE_OUTPUT')
  for(const x of outputs)if(schemaContradiction(x.schema))add('EMPTY_RANGE',x.field)
  if(outputs.some(x=>x.schema.type==='array'&&x.schema.maxItems===undefined)&&!inputs.some(x=>pageable.test(x.canonical)))add('UNBOUNDED_LIST')
  if(outputs.length>50)add('WIDE_OUTPUT')
  const measured=outputs.filter(x=>quantity.test(x.canonical)||(/(?:value|数值)$/.test(x.canonical)&&quantity.test(compact(name))))
  if(measured.length) {
    if(!outputs.some(x=>unitOutput.test(x.canonical))&&measured.some(x=>!unit.test(x.description)))add('MISSING_OUTPUT_UNIT')
    if(!outputs.some(x=>dateOutput.test(x.canonical)&&!x.canonical.endsWith('update')))add('MISSING_OUTPUT_TIME')
    if(!outputs.some(x=>sourceOutput.test(x.canonical)))add('MISSING_OUTPUT_SOURCE')
  }
}

function dependencies(tools) {
  const edges=[]
  const producers=new Map()
  for(const t of tools) {
    if(!/^(?:search|list|lookup|find|搜索|查找|列出|查询)/i.test(t.name))continue
    for(const out of t.outputs) {
      if(!/(?:^(?:id|code|key)$|编号$|编码$|标识$)/.test(words(out.key).at(-1)??''))continue
      if(!producers.has(out.canonical))producers.set(out.canonical,[])
      producers.get(out.canonical).push([t,out])
    }
  }
  for(const t of tools)for(const input of t.inputs) {
    if(!input.required)continue
    const candidates=producers.get(input.canonical)??[]
    if(!candidates.length)continue
    const context=(input.description.slice(0,2048)+' '+t.description.slice(0,2048)).toLowerCase()
    for(const [producer,output] of candidates) {
      if(producer===t || input.schema.type && output.schema.type && input.schema.type!==output.schema.type)continue
      const named=context.includes(producer.name.toLowerCase())
      if(!named && (candidates.length!==1 || ['id','code','key','编号','编码','标识'].includes(input.canonical)))continue
      ensure(edges.length<2000,'DEPENDENCY_LIMIT')
      edges.push({from:producer.id,output:output.field,to:t.id,input:input.field,basis:named?'NAMED_SOURCE':'FIELD_MATCH'})
    }
  }
  return edges
}

export function review(snapshot) {
  ensure(snapshot?.format==='mcp-inspect/1' && snapshot.ok===true && Array.isArray(snapshot.tools))
  ensure(snapshot.tools.length<=300,'CATALOG_LIMIT')
  const names=new Set(),findings=[]
  let fieldCount=0
  const tools=snapshot.tools.map((entry,index)=>{
    ensure(dict(entry)&&typeof entry.name==='string'&&entry.name.length>=1&&entry.name.length<=256&&dict(entry.inputSchema)&&!names.has(entry.name))
    names.add(entry.name)
    const {definitionHash,discoveredAt,...tool}=entry
    const description=asText(tool.description),inputs=fields(tool.inputSchema,'I'),outputs=fields(tool.outputSchema,'O')
    fieldCount+=inputs.length+outputs.length
    ensure(fieldCount<=5000,'FIELD_LIMIT')
    const bytes=schemaBytes(tool)
    return {id:label('T',index),tool,name:tool.name,style:style(tool.name),normalized:normalizedName(tool.name),
      description,terms:terms(description),inputs,outputs,bytes,
      schemaBytes:schemaBytes(tool.inputSchema)+schemaBytes(tool.outputSchema)}
  })
  const styles=new Set(tools.map(t=>t.style).filter(x=>x!=='other'))
  function add(t,rule,field,extra) {
    ensure(findings.length<10000,'FINDING_LIMIT')
    const kind=['DEFAULT_CONFLICT','EMPTY_RANGE'].includes(rule)?'CONSTRAINT':'ADVISORY'
    findings.push({kind,rule,...(t?{tool:t.id}:{}),...(field?{field}:{}),...extra})
  }
  if(styles.size>1)add(null,'MIXED_STYLES')
  let pairs=0
  for(const [i,t] of tools.entries()) {
    examine(t,(...args)=>add(t,...args))
    for(const u of tools.slice(i+1)) {
      pairs++
      const related=t.normalized && t.normalized===u.normalized
      const sameDescription=!!t.description && t.description===u.description
      const similarity=sameDescription?100:descriptionOverlap(t.terms,u.terms)
      if(related)add(t,'NAME_OVERLAP',null,{otherTool:u.id})
      if(sameDescription || similarity>=80) {
        add(t,sameDescription?'DUPLICATE_DESCRIPTION':'DESCRIPTION_OVERLAP',null,{otherTool:u.id,similarity})
        const a=t.tool.annotations?.readOnlyHint,b=u.tool.annotations?.readOnlyHint
        if(typeof a==='boolean'&&typeof b==='boolean'&&a!==b)add(t,'SIMILAR_BUT_DIFFERENT_EFFECTS',null,{otherTool:u.id})
      }
    }
  }
  const inventory=tools.map(t=>({id:t.id,descriptionChars:[...t.description].length,
    inputFields:t.inputs.length,outputFields:t.outputs.length,schemaBytes:t.schemaBytes,definitionBytes:t.bytes}))
  const total=k=>inventory.reduce((sum,t)=>sum+t[k],0)
  const bytes=total('definitionBytes')+Math.max(0,tools.length-1)+2
  return {format:'catalog-review/1',method:'offline-rules',stats:{
    tools:tools.length,comparedPairs:pairs,descriptionChars:total('descriptionChars'),schemaBytes:total('schemaBytes'),
    definitionBytes:bytes,tokenScenarios:{fourBytes:Math.ceil(bytes/4),twoBytes:Math.ceil(bytes/2)},
    constraints:findings.filter(x=>x.kind==='CONSTRAINT').length,advisories:findings.filter(x=>x.kind==='ADVISORY').length
  },inventory,findings,dependencies:dependencies(tools)}
}
