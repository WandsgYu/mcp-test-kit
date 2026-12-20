#!/usr/bin/env node
import {mkdirSync,writeFileSync,lstatSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {parse,read} from '../consent_review/review.mjs'
import {pack,inspect,report,markdown,reviewAgainst} from './pack.mjs'
const usage=`离线客户交接 · Node 22+
  node client_pack/cli.mjs pack NEW_DIR PAIR.jsonl [--plans PLAN.json]
  node client_pack/cli.mjs retest NEW_DIR BEFORE.jsonl AFTER.jsonl [--plans OLD.json NEW.json]
  node client_pack/cli.mjs review case.json|case.md [--baseline ORIGINAL] [--json]
每个 JSONL 可换为一对 JSON。复测须两轮使用相同的输入文件布局。
只发送人工审阅过的 case.md 或 case.json，原始报告和计划留在本机。`
const advice={
  USAGE:'请运行 --help 核对文件数量和选项。',
  PAIR_REQUIRED:'每轮需要一份 Pi 和一份 WorkBuddy 原始结果。缺少材料时应补齐同计划记录。',
  DISTINCT_CLIENTS:'两份记录来自相同客户端。请补充另一端。',
  INCOMPLETE:'存在中断或未完成的会话。保留原始错误，在授权范围内补充完整一轮。',
  PLAN_MISMATCH:'本轮两端计划摘要不同。每一轮必须使用同一份计划和地址。',
  PROTOCOL_MISMATCH:'本轮两端上游协议不一致。请核对协商版本并重新采集。',
  BINDING_REQUIRED:'缺少原始计划摘要或协议。请使用支持 v2 绑定的 raw_client 重新采集。',
  CATALOG_OR_CASE_COUNT:'本轮目录规模或用例数有冲突。请复核工具集合和计划版本。',
  INVALID_REPORT:'原始结果不完整。请核对版本、扫描页、调用计数及失败判据序号。',
  ORDER:'两轮时间重叠、颠倒或重复使用旧记录。请检查执行顺序及本机时钟。',
  NEED_BOTH_PLANS:'两轮摘要不同。请在客户本机用 --plans 提供原计划和重新授权的新计划。',
  LOCAL_PLAN_MISMATCH:'本机计划与对应轮次结果不符。请提供该轮实际使用的 v2 原件。',
  TASK_CHANGED:'端点、用例、权限、预算或其他任务字段有变。请分别导出为独立基线。',
  CHECKSUM:'文件校验失败。请重新取得客户导出的完整原件。',
  INVALID_PACK:'无法导入。请使用完整 case.md 或 case.json。',
  UNEXPECTED_FIELDS:'存在未允许的记录字段。请勿接收，联系客户重新导出。',
  BINDING_CONFLICT:'轮次别名与绑定变化冲突。请重新导出复测包。',
  BASELINE_REQUIRED:'请用两轮复测包对照之前收到的单轮交接包。',
  BASELINE_DIFFERENT:'首轮版本、页数、尝试次数或结果判定不一致。请客户用最初的两份原件重新导出。',
  EEXIST:'目标已存在，请使用全新私有目录。'
}
function fail(code){throw Object.assign(new Error(code),{code})}
function text(path,limit=256*1024){
  if(lstatSync(path).size>limit)fail('USAGE')
  return read(path)
}
function pair(paths){
  const inputs=paths.map(p=>text(p))
  const rows=inputs.length===1?inputs[0].trim().split(/\r?\n/):inputs
  if(rows.length!==2)fail('PAIR_REQUIRED')
  return rows.map(parse)
}
function decode(path){
  const raw=text(path,2**21).replaceAll('\r\n','\n')
  if(raw.trimStart().startsWith('{'))return parse(raw)
  const pieces=raw.split('\n```json\n')
  if(pieces.length!==2)fail('INVALID_PACK')
  const file=parse(pieces[1].split('\n```')[0])
  if(markdown(file).trimEnd()!==raw.trimEnd())fail('INVALID_PACK')
  return file
}
export function main([action,target,...args]){
  if(!action||action==='--help')return usage
  if(!target)fail('USAGE')
  if(action==='review'){
    const json=args.at(-1)==='--json'
    if(json)args.pop()
    if(args.length&&(args.length!==2||args[0]!=='--baseline'))fail('USAGE')
    const file=decode(target)
    const result=args.length?reviewAgainst(file,decode(args[1])):inspect(file)
    if(json)return JSON.stringify(result,null,2)
    return report(file)+(args.length?'\n首轮匿名记录与已有材料一致。不同导出包的别名各自独立，原件对应关系须由客户确认。\n':'')
  }
  if(!['pack','retest'].includes(action))fail('USAGE')
  const size=action==='pack'?1:2
  const marker=args.indexOf('--plans')
  const files=marker<0?[]:args.splice(marker).slice(1)
  if(marker>=0&&files.length!==size||![size,2*size].includes(args.length))fail('USAGE')
  const width=args.length/size
  const pairs=Array.from({length:size},(_,i)=>pair(args.slice(i*width,(i+1)*width)))
  const file=pack(pairs,files.map(p=>parse(text(p,2**21))))
  const md=markdown(file)
  mkdirSync(target,{mode:0o700})
  for(const [name,body] of [['case.json',JSON.stringify(file,null,2)+'\n'],['case.md',md]]){
    writeFileSync(join(target,name),body,{mode:0o600,flag:'wx'})
  }
  return '已生成 case.md 和 case.json。请人工审阅，仅交接其中一份。'
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{console.log(main(process.argv.slice(2)))}
  catch(err){
    console.error(Object.hasOwn(advice,err?.code)?advice[err.code]:'读取或校验未通过。请检查 UTF-8 文件、计划格式和新目录。')
    process.exitCode=2
  }
}
