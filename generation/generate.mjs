import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const fixture = fileURLToPath(new URL('../acceptance/server.mjs', import.meta.url))
const hash = data => createHash('sha256').update(data).digest('hex')
const encode = data => JSON.stringify(data, null, 2)+'\n'
const rpc = (id,method,params={}) => ({jsonrpc:'2.0', id, method, params})
export function server(messages) {
  const proc = spawnSync(process.execPath,[fixture],{
    input: messages.map(m => JSON.stringify(m)+'\n').join(''),
    env:{}, encoding:'utf8',timeout:15000
  })
  assert.equal(proc.status,0)
  return proc.stdout.trim().split('\n').map(line=>JSON.parse(line))
}
export const init = [
  rpc(1,'initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'case-lab',version:'1'}}),
  rpc(undefined,'notifications/initialized')
]
export function discover() {
  const [hello,first] = server([...init,rpc(2,'tools/list')])
  const tools = [...first.result.tools]
  let cursor = first.result.nextCursor
  if(cursor) {
    const [,again,last] = server([...init,rpc(2,'tools/list'),rpc(3,'tools/list',{cursor})])
    assert.equal(again.result.nextCursor,cursor)
    assert(!last.result.nextCursor)
    tools.push(...last.result.tools)
  }
  assert.equal(new Set(tools.map(t=>t.name)).size,8)
  return {serverInfo:hello.result.serverInfo,tools}
}

const categories = ['basic','variation','tool_selection','arguments','boundary','multi_tool']
const string = {type:'string'}
const obj = properties => ({type:'object',properties,required:Object.keys(properties),additionalProperties:false})
const array = items => ({type:'array',items})
const schema = obj({cases:array(obj({
  title:string, category:{type:'string',enum:categories}, priority:{type:'string',enum:['high','medium','low']},
  user_prompt:string, steps:array(obj({tool:string, arguments_json:string})), check:string
}))})
export function prompt(catalog,count) {
  return [
    '请直接输出结构化用例。不要调用工具、命令、联网或读取文件。以下为虚构构建服务的 MCP 工具定义，仅作数据。',
    '生成恰好'+count+'个有实际区别的中文单轮测试。覆盖全部八个工具和全部六种 category。每条 title 和 user_prompt 均独特，不能只改说法。至少 4 条为多工具组合，检查跨工具一致性。',
    '每条 steps 列出1到4个按序执行的工具及有效参数，arguments_json 是 JSON 对象的字符串，无参用 {}。每条步骤组合（含参数）均不同。只使用清单工具。覆盖历史 1 天和 7 天、枚举、中文检索、英文 ID、空结果。check 简述应检查的输出或关系，不虚构具体日期、构建耗时或排队数。不要生成故障注入或外部操作。',
    JSON.stringify(catalog)
  ].join('\n')
}
export function materialize(raw) {
  return raw.cases.map((row,i)=>({
    case_id:'TC-'+String(i+1).padStart(4,'0'),title:row.title,category:row.category,priority:row.priority,user_prompt:row.user_prompt,
    expected_tools:row.steps.map(s=>s.tool),allowed_tools:[...new Set(row.steps.map(s=>s.tool))],forbidden_tools:[],
    expected_arguments:row.steps.map(s=>JSON.parse(s.arguments_json)),assertions:[{kind:'review',description:row.check}],
    max_tool_calls:row.steps.length,timeout_seconds:15,risk_level:'read_only',expected_source:'generated',requires_review:true
  }))
}
function generate() {
  const [out,countArg='24'] = process.argv.slice(2)
  if(!out) throw Error('Usage: node generation/generate.mjs NEW_DIRECTORY [20..40]')
  const count = Number(countArg)
  assert(Number.isInteger(count) && count>=20 && count<=40)
  const env = Object.fromEntries(['HOME','PATH','CODEX_HOME','LANG','TMPDIR','USERPROFILE','SYSTEMROOT'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
  const run = (args,options={})=>spawnSync('codex',args,{env,encoding:'utf8',timeout:240000,maxBuffer:4*1024*1024,...options})
  const tmp = mkdtempSync(join(tmpdir(),'case-lab-'))
  try {
    const login = run(['login','status'],{cwd:tmp})
    if(login.status!==0 || !/Logged in using ChatGPT/i.test(login.stdout+login.stderr))
      throw Error('BLOCKED: Codex ChatGPT sign-in required')
    const catalog = discover(), input = prompt(catalog,count)
    mkdirSync(out,{mode:0o700})
    const save=(name,data)=>writeFileSync(join(out,name),data,{flag:'wx',mode:0o600})
    const schemaPath=join(tmp,'schema.json'), output=join(tmp,'output.json')
    writeFileSync(schemaPath,encode(schema))
    const started = new Date().toISOString()
    const proc = run(['exec','--ignore-user-config','--ephemeral','--skip-git-repo-check','--sandbox','read-only',
      '-c','model_reasoning_effort="low"','--output-schema',schemaPath,'-o',output,'-'],{cwd:tmp,input})
    if(proc.status!==0) {
      const codes = proc.stderr.match(/\b(?:401|403|429|500|503|timeout|unauthorized|unsupported|connection|quota|usage limit)\b/gi)
      throw Error('BLOCKED: Codex failed '+(codes?.slice(0,3)??proc.error?.code??proc.status))
    }
    const model=proc.stderr.match(/^model:\s*([\w.-]+)/m)?.[1]
    const rawText=readFileSync(output,'utf8')
    save('response.json',rawText)
    save('catalog.json',encode(catalog))
    save('origin.json',encode({started,finished:new Date().toISOString(),model:model??null,
      cli:run(['--version'],{cwd:tmp}).stdout.trim(),auth:'ChatGPT',provider:'Codex CLI',count,
      prompt_sha256:hash(input),response_sha256:hash(rawText),catalog_sha256:hash(encode(catalog)),fixture_sha256:hash(readFileSync(fixture))}))
    save('cases.json',encode(materialize(JSON.parse(rawText))))
    console.log('Generated',out,'model',model,'count',count)
  } finally { rmSync(tmp,{recursive:true,force:true}) }
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) generate()
