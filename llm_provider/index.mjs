import { request as http } from 'node:http'
import { request as https } from 'node:https'
import { setTimeout as delay } from 'node:timers/promises'
import { isDeepStrictEqual as equal } from 'node:util'
import { Stop } from './stop.mjs'

const object = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const count = v => Number.isSafeInteger(v) && v >= 0
const requireValue = (valid, code) => { if (!valid) throw new Stop('PROVIDER_' + code) }
const bounded = (value, min, max) => {
  requireValue(Number.isSafeInteger(value) && value >= min && value <= max, 'INVALID_LIMIT')
  return value
}
const asJson = (text, code) => {
  try { return JSON.parse(text) } catch { throw new Stop('PROVIDER_' + code) }
}

function target(endpoint, remoteApproval, keyEnv) {
  requireValue(typeof endpoint === 'string' && /^https?:\/\/[A-Za-z0-9.-]+(?::[1-9]\d{0,4})?(?:\/[A-Za-z0-9_.~-]+)*\/?$/.test(endpoint) &&
    !endpoint.split('/').some(part => part === '.' || part === '..'), 'INVALID_ENDPOINT')
  let url
  try { url = new URL(endpoint) } catch { throw new Stop('PROVIDER_INVALID_ENDPOINT') }
  const local = /^http:\/\/127\.0\.0\.1:[1-9]\d{3,4}\/v1\/?$/.test(endpoint) && Number(url.port) >= 1024
  if (local) {
    requireValue(keyEnv === undefined, 'LOCAL_AUTH_DISABLED')
  } else {
    requireValue(url.protocol === 'https:', 'HTTPS_REQUIRED')
    requireValue(remoteApproval === endpoint, 'REMOTE_NOT_APPROVED')
    requireValue(typeof keyEnv === 'string' && /^[A-Z][A-Z0-9_]{0,55}_API_KEY$/.test(keyEnv), 'KEY_ENV_REQUIRED')
  }
  url.pathname = url.pathname.replace(/\/$/,'') + '/chat/completions'
  return {url,local}
}

// Support the small schema dialect used by controlled/loop.mjs. Fail closed for other keywords.
function schemaCheck(s, depth=0) {
  const keywords = ['anyOf','type','properties','required','additionalProperties','items','enum','description','title','minimum','maximum','minLength','maxLength']
  requireValue(depth < 32 && object(s) && Object.keys(s).every(k => keywords.includes(k)), 'UNSUPPORTED_SCHEMA')
  if (s.anyOf) {
    requireValue(Array.isArray(s.anyOf) && s.anyOf.length && Object.keys(s).every(k => ['anyOf','description','title'].includes(k)), 'UNSUPPORTED_SCHEMA')
    for (const part of s.anyOf) schemaCheck(part,depth+1)
    return
  }
  requireValue(['object','array','string','integer','number','boolean','null'].includes(s.type),'UNSUPPORTED_SCHEMA')
  if ('enum' in s) requireValue(Array.isArray(s.enum) && s.enum.length,'UNSUPPORTED_SCHEMA')
  for (const k of ['minLength','maxLength']) if (k in s) requireValue(count(s[k]),'UNSUPPORTED_SCHEMA')
  for (const k of ['minimum','maximum']) if (k in s) requireValue(Number.isFinite(s[k]),'UNSUPPORTED_SCHEMA')
  if (s.type === 'object') {
    requireValue(object(s.properties) && (!('additionalProperties' in s) || typeof s.additionalProperties==='boolean') &&
      (!('required' in s) || (Array.isArray(s.required) && s.required.every(k=>typeof k==='string' && Object.hasOwn(s.properties,k)))),'UNSUPPORTED_SCHEMA')
    for (const part of Object.values(s.properties)) schemaCheck(part,depth+1)
  }
  if (s.type==='array') schemaCheck(s.items,depth+1)
}

function matches(value,s) {
  if (s.anyOf) return s.anyOf.some(part=>matches(value,part))
  if (s.enum && !s.enum.some(item=>equal(item,value))) return false
  switch (s.type) {
    case 'object': return object(value) && (s.required??[]).every(k=>Object.hasOwn(value,k)) &&
      Object.entries(value).every(([k,v])=>Object.hasOwn(s.properties,k)?matches(v,s.properties[k]):s.additionalProperties!==false)
    case 'array': return Array.isArray(value) && value.every(v=>matches(v,s.items))
    case 'string': return typeof value==='string' && !([...value].length<s.minLength || [...value].length>s.maxLength)
    case 'number':
    case 'integer': return Number.isFinite(value) && (s.type==='number'||Number.isInteger(value)) && !(value<s.minimum || value>s.maximum)
    case 'null': return value===null
    default: return typeof value==='boolean'
  }
}

function usageOf(u) {
  if (!object(u)) return null
  const n = value => count(value)?value:null
  return {input:n(u.prompt_tokens),output:n(u.completion_tokens),cachedInput:n(u.prompt_tokens_details?.cached_tokens),
    reasoning:n(u.completion_tokens_details?.reasoning_tokens),total:n(u.total_tokens)}
}

function interpret(data, tools, schema) {
  const choice = data?.choices?.[0]
  const message = choice?.message
  requireValue(message?.role==='assistant','INVALID_RESPONSE')
  requireValue(!message.refusal && choice.finish_reason!=='content_filter','REFUSED')
  requireValue(choice.finish_reason!=='length','TRUNCATED')
  const calls=message.tool_calls??[]
  requireValue(Array.isArray(calls) && calls.length<=64,'INVALID_TOOL_CALL')
  const toolCalls=calls.map(call=>{
    const fn=call?.function
    requireValue(call?.type==='function' && typeof fn?.name==='string' && tools.some(t=>t.function.name===fn.name),'UNDECLARED_TOOL')
    requireValue(typeof call.id==='string' && call.id && typeof fn.arguments==='string','INVALID_TOOL_CALL')
    const args=asJson(fn.arguments,'INVALID_TOOL_ARGUMENTS')
    requireValue(object(args),'INVALID_TOOL_ARGUMENTS')
    return {id:call.id,name:fn.name,arguments:args,rawArguments:fn.arguments}
  })
  requireValue(new Set(toolCalls.map(c=>c.id)).size===toolCalls.length,'DUPLICATE_CALL_ID')
  const text=message.content??null
  requireValue(typeof text==='string'||(text===null && toolCalls.length),'INVALID_RESPONSE')
  const result={text,toolCalls,model:typeof data.model==='string'?data.model:null,usage:usageOf(data.usage),
    finishReason:choice.finish_reason??null}
  if (schema) {
    result.decision=asJson(text,'INVALID_JSON')
    requireValue(matches(result.decision,schema),'SCHEMA_MISMATCH')
  }
  return result
}

async function send(target, body, key, ms) {
  const headers={'content-type':'application/json',accept:'application/json','content-length':Buffer.byteLength(body)}
  if (key) headers.authorization='Bearer '+key
  const controller = new AbortController()
  const timer=setTimeout(()=>controller.abort(),ms)
  try {
    const response = await new Promise((resolve,reject)=>{
      const req=(target.local?http:https)(target.url,{
        method:'POST',headers,signal:controller.signal,agent:false,rejectUnauthorized:true
      },resolve)
      req.on('error',reject)
      req.end(body)
    })
    const status=response.statusCode
    if (status!==200) {
      const hint=response.headers['retry-after']
      response.destroy()
      const after=hint===undefined?null:/^\d+$/.test(hint)?Number(hint)*1000:Math.max(0,Date.parse(hint)-Date.now())
      return {status,after}
    }
    if (!/^application\/json\b/i.test(response.headers['content-type']??'')) {
      response.destroy()
      throw new Stop('PROVIDER_CONTENT_TYPE')
    }
    const chunks=[]
    let size=0
    for await (const chunk of response) {
      requireValue((size+=chunk.length)<=2*1024*1024,'RESPONSE_TOO_LARGE')
      chunks.push(chunk)
    }
    const raw=Buffer.concat(chunks).toString('utf8')
    requireValue(!key||!raw.includes(key),'CREDENTIAL_ECHO')
    const data=asJson(raw,'INVALID_RESPONSE')
    requireValue(!key||!JSON.stringify(data).includes(key),'CREDENTIAL_ECHO')
    return {status,data}
  } catch(error) {
    if(error instanceof Stop) throw error
    throw new Stop(controller.signal.aborted?'PROVIDER_TIMEOUT':'PROVIDER_TRANSPORT')
  } finally {clearTimeout(timer)}
}

export function createProvider({endpoint,model,keyEnv,remoteApproval,timeoutMs=60000,maxRequests=4,maxRetries=0,maxTokens}={}) {
  const dest=target(endpoint,remoteApproval,keyEnv)
  requireValue(typeof model==='string' && /^[a-zA-Z0-9][a-zA-Z0-9._:/@-]{0,159}$/.test(model),'MODEL_NAME')
  bounded(maxRequests,1,10000)
  bounded(maxRetries,0,5)
  bounded(timeoutMs,1,600000)
  if(maxTokens!==undefined) bounded(maxTokens,1,1000000)
  const info=Object.freeze({provider:'openai_compatible',requestedModel:model,local:dest.local,
    nativeToolCalling:'requested-on-demand',structuredOutput:'requested-on-demand',retries:maxRetries,maxRequests,timeoutMs})
  const counters={requests:0,retries:0,completed:0,missingUsage:0,input:0,output:0}
  async function chat({messages,tools=[],schema,timeout=timeoutMs}={}) {
    const start=performance.now()
    const deadline=start+Math.min(timeoutMs,bounded(timeout,1,600000))
    requireValue(Array.isArray(messages)&&messages.length&&messages.every(m=>object(m)&&
      ['system','developer','user','assistant','tool'].includes(m.role)),'INVALID_MESSAGES')
    requireValue(Array.isArray(tools)&&tools.every(t=>t?.type==='function'&&typeof t.function?.name==='string'&&
      /^[a-zA-Z0-9_-]{1,64}$/.test(t.function.name)),'INVALID_TOOLS')
    const payload={model,messages,stream:false}
    if(tools.length)payload.tools=tools
    if(maxTokens!==undefined)payload.max_tokens=maxTokens
    if(schema!==undefined) {
      requireValue(!tools.length,'MIXED_MODE')
      schemaCheck(schema)
      payload.response_format={type:'json_schema',json_schema:{name:'result',strict:true,schema}}
    }
    let body
    try {body=JSON.stringify(payload)} catch {throw new Stop('PROVIDER_INVALID_REQUEST')}
    requireValue(Buffer.byteLength(body)<=2*1024*1024,'REQUEST_TOO_LARGE')
    const key=dest.local?null:process.env[keyEnv]
    requireValue(dest.local||(typeof key==='string'&&/^[!-~]{1,4096}$/.test(key)),'KEY_MISSING')
    requireValue(!key||!body.includes(key),'CREDENTIAL_IN_PROMPT')
    const captured=JSON.parse(body)
    for(let n=0;;n++) {
      const ms=Math.ceil(deadline-performance.now())
      requireValue(ms>0,'TIMEOUT')
      requireValue(counters.requests<maxRequests,'REQUEST_LIMIT')
      counters.requests++
      if(n)counters.retries++
      const {status,after,data}=await send(dest,body,key,ms)
      if(status===200) {
        const usage=usageOf(data?.usage)
        if(usage?.input==null||usage?.output==null)counters.missingUsage++
        counters.input+=usage?.input??0
        counters.output+=usage?.output??0
        const result=interpret(data,captured.tools??[],captured.response_format?.json_schema.schema)
        counters.completed++
        return {...result,durationMs:Math.round(performance.now()-start),attempts:n+1}
      }
      if(![429,502,503,504].includes(status)||n>=maxRetries)throw new Stop('PROVIDER_HTTP_'+status)
      requireValue(counters.requests<maxRequests,'REQUEST_LIMIT')
      const wait=Number.isFinite(after)?after:200*2**n
      requireValue(wait<deadline-performance.now(),'TIMEOUT')
      await delay(wait)
    }
  }
  const decide=({prompt,schema,timeout})=>{
    requireValue(typeof prompt==='string'&&prompt.length&&object(schema),'INVALID_DECISION_REQUEST')
    return chat({messages:[{role:'user',content:prompt}],schema,timeout})
  }
  return {info,chat,decide,stats:()=>({...counters,remaining:maxRequests-counters.requests})}
}
