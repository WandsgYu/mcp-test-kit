// Only the local synthetic build fixture is eligible for model runs.
import {spawnSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,mkdirSync,rmSync} from 'node:fs'
import {tmpdir,release,platform,arch} from 'node:os'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {score} from './score.mjs'
import {probe} from '../engine/probe.mjs'
const server=fileURLToPath(new URL('../acceptance/server.mjs',import.meta.url))
const model=process.env.MCP_TEST_MODEL || 'gpt-6.3-astra'
const cases=[
  ['最新构建平均耗时是多少？','get_duration',{},'72150毫秒','72150'],
  ['构建排队数有多少个？','get_queued',{},'860个','860'],
  ['今天构建提交数减去完成数是多少？','compare_indicators',{},'25个','25'],
  ['查一下最近三天的构建平均耗时，按日期升序列出，数字间用逗号分隔，单位只写一次。','get_indicator_history',{days:3},'72000,72075,72150毫秒','72075'],
  ['最近三天的构建平均耗时，最后一天比第一天增加了多少毫秒？','get_indicator_history',{days:3},'150毫秒','72000']
]
const version=spawnSync('codex',['--version'],{encoding:'utf8'}).stdout.trim()
const base=process.argv[2] || 'reports'
mkdirSync(base,{recursive:true})
const out=mkdtempSync(join(base,'codex-'))
console.log(out)
const records=[]
for(const [question,tool,args,expected,contains] of cases){
 const direct=await probe({command:[process.execPath,server],args,transport:'stdio',call:tool,contains,timeout:10000})
 const cwd=mkdtempSync(join(tmpdir(),'mcp-build-'))
 const prompt='仅通过 build MCP 查询演示项目数据。禁止使用终端、文件和网络搜索。只回答数值与单位，耗时单位用毫秒。'+question
 const startedAt=new Date().toISOString()
 const run=spawnSync('codex',['exec','--ignore-user-config','--ephemeral','--skip-git-repo-check','--sandbox','read-only',...(model==="CLI default"?[]:["-m",model]),
 '-c','mcp_servers.build.command='+JSON.stringify(process.execPath),'-c','mcp_servers.build.args='+JSON.stringify([server]),'-c','model_reasoning_effort="low"','--json',prompt],
 {cwd,timeout:90000,encoding:'utf8',maxBuffer:4000000,stdio:['ignore','pipe','pipe']})
 rmSync(cwd,{recursive:true,force:true})
 const events=run.stdout.split('\n').flatMap(line=>{try{return [JSON.parse(line)]}catch{return []}})
 const items=events.filter(x=>x.type==='item.completed').map(x=>x.item)
 const calls=items.filter(x=>x.type==='mcp_tool_call'&&x.server==='build').map(({tool,arguments:input,status,result})=>({tool,input,status,value:result?.structured_content}))
 const answer=items.findLast(x=>x.phase==='final_answer')?.text??''
 const evaluation=score({tool,args,calls,answer,expected})
 const status=run.status!==0?'BLOCKED':evaluation.task
 const record={evaluation,startedAt,elapsedMs:Date.now()-Date.parse(startedAt),version,platform:platform(),os:release(),arch:arch(),requestedModel:model,prompt,tool,args,expected,direct,calls,answer,status,usage:events.find(x=>x.type==='turn.completed')?.usage}
 records.push(record)
 writeFileSync(join(out,'case-'+records.length+'.json'),JSON.stringify(record,null,2))
 console.log(status,direct.ok,answer.slice(0,80))
 if(status==='BLOCKED'){console.error(events.find(x=>x.type==='turn.failed')?.error?.message?.slice(0,160));break}
}
writeFileSync(join(out,'README.md'),['# Codex · 演示构建', '',version+' · '+model+' · '+platform()+' '+arch(),'','| 证据 | 直调内容断言 | 工具 | 最终回答 | 任务 |','|---|---|---|---|---|',...records.map((r,i)=>'| [#'+(i+1)+'](case-'+(i+1)+'.json) | '+(r.direct.ok?'PASS':'FAIL')+' | '+r.calls.map(x=>x.tool).join(', ')+' | '+r.answer.replace(/[|\n]/g,' ')+' | '+r.status+' |')].join('\n')+'\n')
if(records.some(x=>x.status!=='PASS'||!x.direct.ok))process.exitCode=1
