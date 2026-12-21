// Pure offline projection shared by the CLI and the browser.
const need=ok=>{if(!ok)throw Error('INVALID_TRIAL')}
const num=(n,max=1000000)=>Number.isSafeInteger(n)&&n>=0&&n<=max
const sum=ns=>ns.reduce((a,b)=>a+b,0)
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)
const date=s=>typeof s==='string'&&new Date(s).toISOString()===s
const results=new Set(['EVIDENCE','SERVER_CHECK','CLIENT_CHECK','NO_ANSWER','FINAL_MISMATCH','NO_CALL','MULTIPLE_CALLS','NOT_VISIBLE','WRONG_TOOL','INVALID_ARGUMENTS','WRONG_ARGUMENTS'])
export function validate(r){
 need(r.format==='agent-trial/1'&&r.completed===true&&['pi','workbuddy'].includes(r.client))
 need(hash(r.planHash)&&hash(r.questionsHash)&&date(r.time)&&r.os==='darwin'&&['original','merged'].includes(r.layout))
 need(num(r.maxCalls,30)&&r.maxCalls>0&&num(r.maxPosts,12000)&&Array.isArray(r.rows)&&r.rows.length===r.maxCalls)
 let prev=Date.parse(r.time)
 for(const [i,row] of r.rows.entries()){
   need(row.case===i+1&&date(row.started)&&prev<=Date.parse(row.started)&&!row.error&&!row.closeWarning)
   prev=Date.parse(row.started)
   need(row.version===(r.client==='pi'?'1.10.0':'2.191.3')&&results.has(row.outcome))
   need(typeof row.attempted==='boolean'&&typeof row.visible==='boolean'&&typeof row.terminalMatch==='boolean')
   need(Array.isArray(row.sizes)&&row.sizes.length>0&&row.sizes.length<=100&&row.sizes.every(x=>num(x,128)))
   const total=sum(row.sizes)
   need(total>0&&total<=128&&num(row.pagesRead,r.layout==='merged'?1:row.sizes.length)&&row.pagesRead>0)
   need(num(row.declared,r.layout==='merged'?total:sum(row.sizes.slice(0,row.pagesRead))))
   need(!row.visible||row.declared>0)
   need(row.visible===(row.outcome!=='NOT_VISIBLE'))
   need(Array.isArray(row.rounds)&&row.rounds.length===(row.attempted?2:row.declared?1:0))
   for(const v of row.rounds)need(num(v.ms)&&[v.input,v.output].every(n=>n===null||num(n,10000000)))
   need(Array.isArray(row.scans)&&row.scans.length===(row.attempted?2:1))
   need(row.scans.every(s=>s.code==='OK'&&s.tools===total&&num(s.pages,100)&&s.pages>0)&&row.scans[0].pages===row.sizes.length)
   need(row.requests===2+sum(row.scans.map(x=>x.pages))+Number(row.attempted))
   if(row.answer!==undefined)need(row.terminalMatch&&typeof row.answer==='string'&&row.answer.length>0&&row.answer.length<=32768)
   if(row.attempted){
     need(row.visible&&row.proposed.length===1&&num(row.proposed[0],total)&&row.proposed[0]>0&&num(row.callMs))
     need(['EVIDENCE','CLIENT_CHECK','SERVER_CHECK','FINAL_MISMATCH','NO_ANSWER'].includes(row.outcome))
     const ok=s=>s?.code==='OK'&&Array.isArray(s.failed)&&s.failed.length===0
     if(row.outcome==='EVIDENCE')need(row.terminalMatch&&ok(row.server)&&ok(row.client)&&row.code==='OK')
     if(row.outcome==='SERVER_CHECK')need(!ok(row.server))
     if(row.outcome==='CLIENT_CHECK')need(ok(row.server)&&!ok(row.client))
   }else need(!row.server&&!row.client&&['NO_CALL','WRONG_TOOL','MULTIPLE_CALLS','INVALID_ARGUMENTS','WRONG_ARGUMENTS','NOT_VISIBLE','FINAL_MISMATCH'].includes(row.outcome))
 }
 need(r.evidence===r.rows.filter(x=>x.outcome==='EVIDENCE').length)
 need(r.posts===sum(r.rows.map(x=>x.requests))&&r.posts<=r.maxPosts&&r.calls===r.rows.filter(x=>x.attempted).length)
 const turns=r.rows.flatMap(x=>x.rounds)
 need(r.usage.requests===turns.length&&r.usage.completed===turns.length&&r.usage.retries===0)
 for(const k of ['input','output'])need(r.usage[k]===sum(turns.map(x=>x[k]??0)))
 return r
}
export function compare(a,b){
 validate(a)
 validate(b)
 need(a.planHash===b.planHash&&a.questionsHash===b.questionsHash&&a.maxCalls===b.maxCalls&&a.time!==b.time)
 const times=new Set(a.rows.map(x=>x.started))
 need(b.rows.every(x=>!times.has(x.started)))
 return a.rows.map((before,i)=>{
   const after=b.rows[i],one=before.outcome==='EVIDENCE',two=after.outcome==='EVIDENCE'
   return {before,after,index:i,change:one===two?two?'BOTH':'NEITHER':two?'GAIN':'LOSS'}
 })
}
export function summary(a,b,en=false){
 const t=(cn,us)=>en?us:cn
 const pairs=compare(a,b)
 const lines=['# '+t('回答复测','Answer retest'),'']
 for(const r of [a,b]){
   const name=r.client==='pi'?'Pi':'WorkBuddy Code CLI'
   const layout=r.layout==='merged'?t('合并单页','Merged'):t('原始分页','Original')
   lines.push('- '+name+' '+r.rows[0].version+' · '+layout+' · '+t('有调用证据 ','Evidence ')+r.evidence+'/'+r.maxCalls+
     ' · '+r.calls+' tools/call · '+r.usage.requests+t(' 次模型请求',' model requests'))
 }
 lines.push('',t('| 题号 | 首次 | 对照 | 首轮工具数 | 调用次数 | 模型请求 |','| # | First | Comparison | First-turn tools | Calls | Model requests |'),'| --- | --- | --- | --- | --- | --- |')
 for(const {index,before:x,after:y} of pairs){
   const field=fn=>fn(x)+' → '+fn(y)
   lines.push('| '+[index+1,x.outcome,y.outcome,field(r=>r.declared),field(r=>Number(r.attempted)),field(r=>r.rounds.length)].join(' | ')+' |')
 }
 lines.push('',t('EVIDENCE 表示实际调用符合批准的工具和参数，服务与客户端判据都通过，终端收到模型回答。请另行核对回答内容。','EVIDENCE requires the approved tool and arguments, passing server and client checks, and delivery of the model reply. Review the answer itself separately.'),'')
 return lines.join('\n')
}
