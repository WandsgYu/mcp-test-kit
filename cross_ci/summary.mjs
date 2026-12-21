import {targets,versions} from './policy.mjs'
const requireValue=ok=>{if(!ok)throw Error('INVALID_MATRIX')}
const verdicts=new Set(['PASS','HIDDEN','SERVER','CLIENT','CHANNEL','BLOCKED','INTERRUPTED'])
const stages=[null,'BUDGET','OUTPUT_SCHEMA','POST_LIMIT','PROTOCOL_CHANGED','TIMEOUT','BINDING','READ_ONLY_HINT','CLIENT_VERSION','EXECUTION']
const fields='format run digest os arch client version complete ok cleanup ms posts calls pagesRead pages verdicts stage'.split(' ')
const clients={codex:'Codex CLI',claude:'Claude Code',workbuddy:'WorkBuddy Code CLI',pi:'Pi',sdk:'Python SDK'}
const operating={win32:'Windows',darwin:'macOS',linux:'Ubuntu'}
const num=(n,max)=>Number.isSafeInteger(n)&&n>=0&&n<=max
function selection(names,table){
 requireValue(Array.isArray(names)&&names.length&&new Set(names).size===names.length)
 for(const key of names)requireValue(typeof key==='string'&&Object.hasOwn(table,key))
}
function check(row,run,client,os,size,limit){
 requireValue(row&&Object.keys(row).length===fields.length&&fields.every(k=>Object.hasOwn(row,k)))
 requireValue(row.format==='mcp-hosted/2'&&row.run===run&&typeof row.digest==='string'&&/^[0-9a-f]{64}$/.test(row.digest))
 requireValue(row.client===client&&row.os===os&&['x64','arm64'].includes(row.arch))
 requireValue(row.version===versions[client]||row.version===null)
 requireValue([row.ok,row.complete,row.cleanup].every(v=>typeof v==='boolean')&&stages.includes(row.stage))
 requireValue(Array.isArray(row.verdicts)&&row.verdicts.length===size&&row.verdicts.every(v=>verdicts.has(v)))
 requireValue(num(row.ms,600000)&&num(row.posts,limit)&&num(row.calls,size)&&row.posts>=row.calls)
 requireValue(num(row.pagesRead,100)&&(row.pages===null?row.pagesRead===0:num(row.pages,100)&&row.pages>=row.pagesRead))
 const completedCalls=row.verdicts.filter(v=>!['BLOCKED','HIDDEN'].includes(v)).length
 requireValue(row.calls===completedCalls&&row.complete===(row.stage===null))
 const full=row.complete&&row.cleanup&&row.version!==null&&row.verdicts.every(v=>v==='PASS')
 requireValue(row.ok===full)
 if(row.complete)requireValue(row.pages>0&&row.pagesRead>0&&row.posts>=2+row.pages+row.calls*2)
 return row
}
export function aggregate(rows,{os,selected,run,size,pages}){
 selection(os,targets);selection(selected,clients)
 requireValue(typeof run==='string'&&/^[1-9][0-9]{0,18}$/.test(run)&&num(size,3)&&size>0&&num(pages,20)&&pages>0)
 const limit=2+pages+size*(1+pages)
 const expected=os.length*selected.length
 requireValue(rows.length<=expected)
 const byKey=new Map()
 let digest
 for(const row of rows){
   requireValue(os.includes(row?.os)&&selected.includes(row?.client))
   check(row,run,row.client,row.os,size,limit)
   const k=row.os+'-'+row.client
   digest??=row.digest
   requireValue(!byKey.has(k)&&row.digest===digest)
   byKey.set(k,row)
 }
 const jobs=[]
 for(const id of os)for(const client of selected){
   const found=byKey.get(id+'-'+client)
   jobs.push(found??{os:id,client,stage:'MISSING',ok:false,verdicts:Array(size).fill('MISSING')})
 }
 const counts={}
 for(const code of jobs.flatMap(job=>job.verdicts))counts[code]=(counts[code]??0)+1
 const sum=field=>rows.reduce((total,row)=>total+row[field],0)
 return {format:'mcp-acceptance/1',run,digest:digest??null,ok:jobs.every(job=>job.ok),
   size,pages,os,selected,expected,received:rows.length,planned:expected*size,counts,calls:sum('calls'),posts:sum('posts'),jobs}
}
export function markdown(report,en=false){
 const t=(zh,us)=>en?us:zh
 const {ok,expected,received,counts,planned,calls,posts,jobs,size,run}=report
 const lines=['# MCP Server Test · '+(ok?'PASS':'CHECK')+' · '+run,'',
   t('收到任务记录 ','Job records ')+received+'/'+expected+' · '+t('通过 ','Passed ')+(counts.PASS??0)+'/'+planned+
   ' · '+t('已记录调用 ','Recorded calls ')+calls+' · POST '+posts,'']
 const header=[t('系统','OS'),t('客户端','Client'),t('版本','Version'),t('页数','Pages'),...Array.from({length:size},(_,i)=>'#'+(i+1)),t('耗时','Time'),t('状态','Status')]
 lines.push('| '+header.join(' | ')+' |','|'+header.map(()=>' --- ').join('|')+'|')
 for(const row of jobs){
   const state=row.stage??(!row.cleanup?'CLEANUP':row.ok?'PASS':'CHECK')
   lines.push('| '+[operating[row.os],clients[row.client],row.version??'—',row.pages?row.pagesRead+'/'+row.pages:'—',
    ...row.verdicts,row.ms===undefined?'—':(row.ms/1000).toFixed(2)+' s',state].join(' | ')+' |')
 }
 if(received<expected)lines.push('',t('MISSING 表示缺少任务记录。实际请求数可能更高，请先查看该任务日志。','MISSING means no record was received. Actual usage may be higher. Inspect the job log before retrying.'))
 if(counts.HIDDEN)lines.push('',t('HIDDEN 表示首轮模型工具清单中没有指定工具。先对照客户端读到的页数与总页数。','HIDDEN means the tool was absent in the first model request. Compare pages read to the catalog total.'))
 if(counts.SERVER||counts.CLIENT||counts.CHANNEL)lines.push('',t('SERVER 查业务判据，CLIENT 查客户端收到的内容，CHANNEL 查文本与结构化结果的差异。','Check server assertions for SERVER, client returns for CLIENT and the text and structured verdicts for CHANNEL.'))
 lines.push('',t('编号对应已批准计划的用例顺序。脚本控制工具调用，模型推理零次。','Numbers follow the approved plan. Tool calls are controlled. No model inference.'),'')
 return lines.join('\n')
}
