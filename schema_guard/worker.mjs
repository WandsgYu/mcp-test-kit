import {readFileSync} from 'node:fs'
import Ajv from 'ajv'
import Ajv2019 from 'ajv/dist/2019.js'
import Ajv2020 from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'
import {limits,check,GuardError} from './check.mjs'

const object=x=>!!x && typeof x==='object' && !Array.isArray(x)
const identifier=name=>typeof name==='string' && /^[A-Za-z0-9_.-]{1,128}$/.test(name)
function limited(text) {
  const root=JSON.parse(text)
  // Block silently overwritten declarations before compiling a parsed schema.
  const stack=[]
  for (const [part] of text.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}\[\]]/g)) {
    if (part==='{' || part==='[') {
      check(stack.length<=limits.depth,'DOCUMENT_LIMIT')
      stack.push(new Set())
    } else if (part==='}' || part===']') stack.pop()
    else if (part.endsWith(':')) {
      const key=JSON.parse(part.slice(0,-1))
      check(!stack.at(-1).has(key),'DUPLICATE_KEY')
      stack.at(-1).add(key)
    }
  }
  let nodes=0
  function walk(x,d) {
    check(d<=limits.depth && ++nodes<=limits.nodes,'DOCUMENT_LIMIT')
    if (typeof x==='number')check(Number.isFinite(x) && (!Number.isInteger(x)||Number.isSafeInteger(x)),'UNSAFE_NUMBER')
    if (x && typeof x==='object') for(const item of Object.values(x))walk(item,d+1)
  }
  walk(root,0)
  return root
}

function unwrap(x) {
  if (x?.jsonrpc!=='2.0') return x
  check(object(x.result) && !('error' in x),'INVALID_PAGE')
  return x.result
}
function catalogOf(source) {
  let pages,kind
  if (source?.format==='mcp-inspect/1') {
    check(source.ok===true && Array.isArray(source.tools),'INSPECT_FAILED')
    pages=[source]
    kind='SANITIZED_INSPECT'
  } else {
    pages=Array.isArray(source)?source.map(unwrap):[unwrap(source)]
    kind='RAW_PAGES'
  }
  check(pages.length>0 && pages.length<=limits.pages,'PAGE_LIMIT')
  const tools=new Map(),cursors=new Set()
  for(const [index,page] of pages.entries()){
    check(Array.isArray(page?.tools),'INVALID_PAGE')
    if(index===pages.length-1) check(page.nextCursor===undefined,'INCOMPLETE_PAGES')
    else {
      check(typeof page.nextCursor==='string' && page.nextCursor.length>0 && !cursors.has(page.nextCursor),'INVALID_CURSOR')
      cursors.add(page.nextCursor)
    }
    for (const tool of page.tools) {
      check(tools.size<limits.tools,'TOOL_LIMIT')
      check(identifier(tool?.name),'INVALID_TOOL')
      check(!tools.has(tool.name),'DUPLICATE_TOOL')
      tools.set(tool.name,{toolIndex:tools.size+1,page:kind==='RAW_PAGES'?index+1:null,schema:tool.outputSchema})
    }
  }
  check(tools.size>0,'EMPTY_CATALOG')
  return {tools,kind,pageCount:kind==='RAW_PAGES'?pages.length:null}
}

const dialects={
  'http://json-schema.org/draft-07/schema':['draft-07',Ajv],
  'https://json-schema.org/draft/2019-09/schema':['2019-09',Ajv2019],
  'https://json-schema.org/draft/2020-12/schema':['2020-12',Ajv2020]
}
function localOnly(value) {
  if (!value || typeof value!=='object') return
  for(const [k,v] of Object.entries(value)) {
    if (k==='$async') throw new GuardError('ASYNC_SCHEMA')
    if (['$ref','$recursiveRef','$dynamicRef'].includes(k) && typeof v==='string' && !v.startsWith('#'))throw new GuardError('EXTERNAL_REF')
    localOnly(v)
  }
}
function compile(s,providers) {
  if (s===undefined) return {contract:'NO_SCHEMA'}
  if (!object(s) || s.type!=='object')return {contract:'INVALID_SCHEMA'}
  const declared=s.$schema??'https://json-schema.org/draft/2020-12/schema'
  if (typeof declared!=='string')return {contract:'INVALID_SCHEMA'}
  const key=declared.replace(/#$/,'')
  if(!Object.hasOwn(dialects,key))return {contract:'UNSUPPORTED_DIALECT'}
  const [dialect,Provider]=dialects[key]
  try {
    localOnly(s)
    if (!providers.has(dialect)) providers.set(dialect,addFormats(new Provider({
      strictSchema:true,strictTypes:false,strictTuples:false,strictRequired:false,strictNumbers:true,
      validateSchema:true,validateFormats:true,addUsedSchema:false,allErrors:false,ownProperties:true,
      coerceTypes:false,removeAdditional:false,useDefaults:false,verbose:false,logger:false
    })))
    const validate=providers.get(dialect).compile(s)
    return {contract:'READY',dialect,validate}
  } catch(error) {
    return {contract:error instanceof GuardError?error.message:'SCHEMA_COMPILE_ERROR',dialect}
  }
}
const keywords=new Set(('type required properties additionalProperties enum const pattern minLength maxLength format '+
  'minimum maximum exclusiveMinimum exclusiveMaximum multipleOf minItems maxItems uniqueItems items prefixItems contains '+
  'minProperties maxProperties propertyNames dependencies dependentRequired dependentSchemas unevaluatedProperties '+
  'unevaluatedItems allOf anyOf oneOf not if').split(' '))

function outcome(payload,contract) {
  const fail=code=>({status:'FAIL',code})
  if(payload?.jsonrpc==='2.0') {
    if(object(payload.error) && !('result' in payload))return fail('RPC_ERROR')
    if('error' in payload)return fail('INVALID_RESPONSE')
    payload=payload.result
  }
  if(!object(payload) || !Array.isArray(payload.content) ||
    !payload.content.every(b=>typeof b?.type==='string' && (b.type!=='text'||typeof b.text==='string')) ||
    ('isError' in payload && typeof payload.isError!=='boolean'))return fail('INVALID_RESPONSE')
  if(payload.isError)return fail('TOOL_ERROR')
  if(contract.contract!=='READY')return {status:'INCONCLUSIVE',code:contract.contract}
  if(!Object.hasOwn(payload,'structuredContent'))return fail('MISSING_STRUCTURED_CONTENT')
  if(!object(payload.structuredContent))return fail('INVALID_STRUCTURED_CONTENT')
  try {
    if(contract.validate(payload.structuredContent))return {status:'PASS',code:'VALID'}
    const error=contract.validate.errors?.[0]
    const keyword=keywords.has(error?.keyword)?error.keyword:'OTHER'
    const depth=error?.instancePath?.split('/').length-1
    return {...fail('SCHEMA_MISMATCH'),keyword,depth:Number.isInteger(depth)?depth:null}
  } catch {
    return {status:'INCONCLUSIVE',code:'VALIDATION_EXCEPTION'}
  }
}

function main() {
  const {catalog,calls,tool}=JSON.parse(readFileSync(0,'utf8'))
  const {tools,kind,pageCount}=catalogOf(limited(catalog))
  const data=limited(calls)
  const requests=tool===undefined?data:[{tool,result:data}]
  check(Array.isArray(requests) && requests.length>0 && requests.length<=limits.calls,'CALL_COUNT')
  const providers=new Map(),contracts=[]
  for (const entry of tools.values()) {
    const details=compile(entry.schema,providers)
    entry.details=details
    contracts.push({toolIndex:entry.toolIndex,page:entry.page,contract:details.contract,dialect:details.dialect})
  }
  const results=requests.map((r,i)=>{
    check(identifier(r?.tool) && Object.hasOwn(r,'result'),'INVALID_CALL')
    const t=tools.get(r.tool)
    if(!t)return {call:i+1,toolIndex:null,page:null,status:'INCONCLUSIVE',code:'UNKNOWN_TOOL'}
    return {call:i+1,toolIndex:t.toolIndex,page:t.page,...outcome(r.result,t.details)}
  })
  const counts={PASS:0,FAIL:0,INCONCLUSIVE:0}
  for(const row of results)counts[row.status]++
  return {format:'mcp-schema-guard/1',source:kind,pageCount,tools:tools.size,contracts,counts,results}
}
try {console.log(JSON.stringify(main()))}
catch(error) {console.log(JSON.stringify({error:error instanceof GuardError?error.message:'INVALID_DOCUMENT'}))}
