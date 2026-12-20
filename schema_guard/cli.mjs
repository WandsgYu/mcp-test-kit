#!/usr/bin/env node
import {parseArgs} from 'node:util'
import {lstatSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {checkFiles,limits,check,GuardError} from './check.mjs'

const usage=`MCP Schema Guard · local files only
  node cli.mjs --demo [--json] [--out NEW_DIR]
  node cli.mjs --catalog PAGES.json --calls CALLS.json [--json] [--out NEW_DIR]
  node cli.mjs --catalog SNAPSHOT.json --tool NAME --result RESULT.json [--json] [--out NEW_DIR]`

function load(file,limit) {
  const stat=lstatSync(file)
  check(stat.isFile() && stat.size>0 && stat.size<=limit,'FILE_LIMIT')
  return new TextDecoder('utf-8',{fatal:true}).decode(readFileSync(file))
}
const guidance={
  SCHEMA_MISMATCH:'在原文件按调用序号查找结果，对照关键字和对象层数。先检查序列化过程中的类型转换。',
  NO_SCHEMA:'补充工具的 outputSchema 后重新采集目录。',
  EXTERNAL_REF:'在受信任环境内将引用整理为文档内引用。',
  RPC_ERROR:'服务返回 JSON-RPC 错误，请对照请求参数和服务器日志。',
  TOOL_ERROR:'工具报告执行失败。检查错误分支，不按成功输出校验。',
  MISSING_STRUCTURED_CONTENT:'已声明输出契约。成功响应应提供 structuredContent 对象。',
  UNKNOWN_TOOL:'核对工具名、授权范围和工具清单版本。',
  SCHEMA_COMPILE_ERROR:'检查 Schema 方言、关键字、格式名及引用是否受支持。'
}
export function markdown(report) {
  const lines=['# MCP 输出契约核对','',
    (report.source==='RAW_PAGES'?report.pageCount+' 页原始工具目录':'脱敏快照')+' · '+report.tools+' 个工具 · '+report.results.length+' 次调用','',
    '通过 '+report.counts.PASS+'，失败 '+report.counts.FAIL+'，缺少判定条件 '+report.counts.INCONCLUSIVE+'。','',
    '## 工具清单','','| 工具序号 | 页 | 契约 | 方言 |','|---:|---:|---|---|']
  for(const x of report.contracts)lines.push('| '+[x.toolIndex,x.page??'—',x.contract,x.dialect??'—'].join(' | ')+' |')
  lines.push('','## 调用结果','','| 调用序号 | 工具序号 | 结果 | 判据 | 关键字 | 深度 |','|---:|---:|---|---|---|---:|')
  for(const x of report.results)lines.push('| '+[x.call,x.toolIndex??'—',x.status,x.code,x.keyword??'—',x.depth??'—'].join(' | ')+' |')
  lines.push('','## 复核','',
    '序号从 1 开始，工具按页展开。深度从结构化对象根部 0 开始。仅展示首个校验错误。','')
  for(const code of new Set(report.results.map(x=>x.code)))if(guidance[code])lines.push('- '+code+' · '+guidance[code])
  if(report.source==='SANITIZED_INSPECT')lines.push('- 快照会移除敏感字段细节。精确复核请使用受控的原始目录。')
  return lines.join('\n')+'\n'
}
function main() {
  const {values:v}=parseArgs({options:{demo:{type:'boolean'},json:{type:'boolean'},help:{type:'boolean',short:'h'},
    ...Object.fromEntries(['catalog','calls','result','tool','out'].map(k=>[k,{type:'string'}]))}})
  if(v.help){console.log(usage);return 0}
  check(!Object.values(v).includes(''),'ARGUMENTS')
  const batch=v.calls && !v.result && !v.tool
  const single=v.result && v.tool && !v.calls
  check(v.demo ? !v.catalog&&!v.calls&&!v.result&&!v.tool : v.catalog && (batch||single),'ARGUMENTS')
  const catalog=v.demo?new URL('./demo/pages.json',import.meta.url):v.catalog
  const calls=v.demo?new URL('./demo/calls.json',import.meta.url):v.calls??v.result
  const report=checkFiles(load(catalog,limits.catalogBytes),load(calls,limits.callsBytes),v.tool)
  const text=markdown(report),json=JSON.stringify(report,null,2)+'\n'
  if(v.out) {
    mkdirSync(v.out,{mode:0o700})
    for(const [extension,data] of [['md',text],['json',json]])writeFileSync(join(v.out,'report.'+extension),data,{flag:'wx',mode:0o600})
  }
  process.stdout.write(v.json?json:text)
  return report.counts.FAIL?1:report.counts.INCONCLUSIVE?3:0
}
try {process.exitCode=main()}
catch(e) {console.error(e instanceof GuardError?e.message:'Check local files, arguments and output location.');process.exitCode=2}
