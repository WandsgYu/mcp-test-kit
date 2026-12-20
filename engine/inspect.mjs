import { http, stdio, check, Failure } from './transport.mjs'
import { fingerprint, hints, versions } from './probe.mjs'

const object = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const sensitive = /^(authorization|proxy-authorization|cookie|set-cookie|password|passphrase|secret|client_secret|api[-_]?key|access[-_]?token|refresh[-_]?token|token|x-api-key|mcp-session-id)$/i
const mask = '[redacted]'

export function redact(value, secrets = [], nesting = 0) {
  if (nesting > 96) throw new Failure('SIZE')
  if (typeof value === 'string') {
    for (const secret of secrets) if (secret) value = value.replaceAll(secret,mask)
    return value.replace(/\b(?:bearer|basic)\s+[^\s,;"']+/gi,mask)
      .replace(/(\w+:\/\/)[^\s/]+@/g,'$1[redacted]@')
      .replace(/([?&][a-zA-Z0-9_.%-]+=)[^\s&#"']+/g,'$1[redacted]')
      .replace(/\b(authorization|cookie|password|api[_-]?key|token|secret|access_token|refresh_token|client_secret)\s*[:=]\s*[^\r\n]+/gi,'$1=[redacted]')
      .replace(/\b(?:sk-|ghp_|github_pat_|AKIA)[a-zA-Z0-9_-]{12,}/g,mask)
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e]/g,' ')
  }
  if (Array.isArray(value)) return value.map(x => redact(x,secrets,nesting+1))
  if (!object(value)) return value
  return Object.fromEntries(Object.entries(value).map(([key, child]) => {
    let clean
    if (!sensitive.test(key)) clean = redact(child,secrets,nesting+1)
    else if (object(child) && typeof child.type === 'string' && types.has(child.type)) {
      // Keep a parameter's type available to the schema checker, discard examples and defaults.
      clean = { type:child.type }
    } else clean = mask
    return [redact(key,secrets,nesting+1),clean]
  }))
}

const types = new Set(['object','array','string','boolean','number','integer','null'])
function schema(s, top = true) {
  if (!top && typeof s === 'boolean') return true
  if (!object(s) || (top && s.type !== 'object')) return false
  if (s.type !== undefined) {
    const list = Array.isArray(s.type) ? s.type : [s.type]
    if (!list.length || list.some(t => !types.has(t)) || new Set(list).size !== list.length) return false
  }
  if (s.required !== undefined && (!Array.isArray(s.required) || !s.required.every(k => typeof k === 'string') || new Set(s.required).size !== s.required.length)) return false
  if (s.properties !== undefined && (!object(s.properties) || !Object.values(s.properties).every(child => schema(child,false)))) return false
  if (s.enum !== undefined && (!Array.isArray(s.enum) || !s.enum.length)) return false
  for (const key of ['additionalProperties','items','not']) if (key in s && !schema(s[key],false)) return false
  for (const key of ['allOf','anyOf','oneOf']) if (key in s && (!Array.isArray(s[key]) || !s[key].length || !s[key].every(child => schema(child,false)))) return false
  return true
}

export function analyze(tools, protocol) {
  const issues = [], names = new Set(), descriptions = new Set()
  let descriptionChars = 0, schemaBytes = 0
  for (const t of tools) {
    function add(code, field, fix, level = 'advisory') {
      issues.push({ tool:t.name, code, field, level, fix })
    }
    const description = typeof t.description === 'string' ? t.description.trim() : ''
    descriptionChars += description.length
    schemaBytes += Buffer.byteLength(JSON.stringify([t.inputSchema,t.outputSchema]))
    if (names.has(t.name)) add('P008','name','Give each tool a unique name across pages.','error')
    names.add(t.name)
    if (protocol === '2025-11-25' && !/^[a-zA-Z0-9_.-]{1,128}$/.test(t.name)) add('P007','name','Use 1–128 letters, digits, hyphens, periods or underscores.')
    if (/^(?:get|query|search|fetch)_data(?:_v\d+|_new)?$/i.test(t.name)) add('AMBIGUOUS','name','Name the business entity in this tool.')
    if (!schema(t.inputSchema)) add('P009','inputSchema','Check object type, properties, required names and nested schema types.','error')
    if (t.outputSchema !== undefined && !schema(t.outputSchema)) add('P010','outputSchema','Publish an object schema for the structured result.','error')
    if (description.length < 12) add('DESCRIPTION','description','Specify the task, input source and result units.')
    if (description && descriptions.has(description)) add('OVERLAP','description','Explain when to choose this tool over its counterpart.')
    descriptions.add(description)
    for (const [key,s] of Object.entries(t.inputSchema?.properties ?? {})) {
      if (!s?.description) add('PARAMETER','inputSchema.properties.' + key,'Document accepted values and units.')
      if (s?.type === 'string' && /date$/i.test(key) && !s.format && !s.pattern) add('DATE','inputSchema.properties.'+key,'Specify the expected date format.')
    }
    if (!t.outputSchema && ['2025-11-25','2025-06-18'].includes(protocol)) add('OUTPUT','outputSchema','Consider documenting the structured result shape.')
  }
  return { issues, descriptionChars, schemaBytes }
}

const collections = [
  ['tools','tools/list','tools','name'],
  ['resources','resources/list','resources','uri'],
  ['resources','resources/templates/list','resourceTemplates','uriTemplate'],
  ['prompts','prompts/list','prompts','name']
]
export async function inspect(options) {
  const { command, url, token, header, timeout = 10000 } = options
  const offered=options.protocol??versions[0]
  check(versions.includes(offered),'VERSION')
  const secrets = [token,header?.value,...(url ? new URL(url).searchParams.values() : [])].filter(Boolean)
  const started = performance.now()
  const report = { format:'mcp-inspect/1', offered, startedAt:new Date().toISOString(), ok:false,
    transport:command ? 'stdio' : options.transport ?? 'http', auth:{ mode: token ? 'Bearer' : header ? 'custom' : 'none' },
    tools:[], resources:[], resourceTemplates:[], prompts:[], steps:[], warnings:[] }
  const client = command ? stdio(command) : http(options)
  let seq = 0
  async function step(method,params,validate) {
    const entry = { method, ok:false }
    report.steps.push(entry)
    const start = performance.now()
    let timer
    try {
      const message = { jsonrpc:'2.0', ...(validate ? {id:++seq} : {}), method, params }
      const result = await Promise.race([client.send(message),new Promise((_,reject) => {
        timer = setTimeout(() => reject(new Failure('TIMEOUT')),timeout)
      })])
      validate?.(result,entry)
      entry.ok = true
    } catch (error) {
      entry.code = error instanceof Failure ? error.message : 'CONNECTION'
      if (error.auth) Object.assign(report.auth,error.auth)
      entry.fix = hints[entry.code] ?? 'Check the declared capability against the method response.'
      throw error
    } finally {
      clearTimeout(timer)
      entry.ms = Math.round(performance.now()-start)
    }
  }
  try {
    await step('initialize',{ protocolVersion:offered, capabilities:{}, clientInfo:{ name:'mcpservertest', version:'0.1.0' } }, init => {
      check(versions.includes(init.protocolVersion),'VERSION')
      check(typeof init.serverInfo?.name === 'string' && typeof init.serverInfo.version === 'string' && object(init.capabilities),'INIT')
      report.protocol = init.protocolVersion
      report.server = redact(init.serverInfo,secrets)
      report.instructions = redact(init.instructions ?? null,secrets)
      report.capabilities = redact(init.capabilities,secrets)
      for (const [name] of collections) if (Object.hasOwn(init.capabilities,name)) check(object(init.capabilities[name]),'INIT')
    })
    await step('notifications/initialized')
    for (const [cap,method,key,identity] of collections) {
      if (!Object.hasOwn(report.capabilities,cap)) continue
      const cursors = new Set()
      let cursor
      do {
        await step(method,cursor === undefined ? {} : { cursor },(page,entry) => {
          check(Array.isArray(page[key]),'LIST')
          entry.page = cursors.size + 1
          entry.count = page[key].length
          check(report[key].length + entry.count <= 10000,'SIZE')
          for (const raw of page[key]) {
            check(typeof raw?.[identity] === 'string' && raw[identity].length,'LIST')
            const clean = redact(raw,secrets)
            report[key].push({ ...clean, definitionHash:fingerprint(clean), discoveredAt:new Date().toISOString() })
          }
          cursor = page.nextCursor
          if (cursor !== undefined) {
            check(typeof cursor === 'string' && !cursors.has(cursor) && cursors.size < 99,'CURSOR')
            cursors.add(cursor)
          }
        })
      } while (cursor !== undefined)
    }
    report.analysis = analyze(report.tools,report.protocol)
    report.ok = !report.analysis.issues.some(x => x.level === 'error')
  } catch (error) {
    if (!report.steps.at(-1)?.code) throw error
  } finally {
    const warning = await client.close()
    if (warning) report.warnings.push(warning)
    report.durationMs = Math.round(performance.now()-started)
  }
  return report
}
