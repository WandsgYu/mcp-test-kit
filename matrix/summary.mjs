export const titles={codex:'Codex CLI',claude:'Claude Code',sdk:'Python SDK',pi:'Pi',workbuddy:'WorkBuddy Code CLI'}
export function status(row){
  if(row.code==='OK'&&row.server?.code==='OK'&&row.client?.code==='OK')return 'PASS'
  if(row.code==='NOT_VISIBLE'&&row.visible===false)return 'HIDDEN'
  if(row.server&&row.server.code!=='OK')return 'SERVER'
  if(row.client&&row.client.code!=='OK')return 'CLIENT'
  return row.attempted?'INTERRUPTED':'BLOCKED'
}
export function summarize(reports,selected,size){
  const cells=Array.from({length:size},(_,i)=>reports.map(r=>status(r.results[i])))
  const totals={passed:0,hidden:0,server:0,client:0,interrupted:0,blocked:0}
  for(const k of cells.flat())totals[k==='PASS'?'passed':k.toLowerCase()]++
  const channelIssues=reports.flatMap(r=>r.results.filter(x=>x.serverText&&x.server&&JSON.stringify(x.serverText)!==JSON.stringify(x.server)).map(x=>({client:r.client,case:x.case})))
  const skipped=selected.slice(reports.length)
  const planned=size*selected.length
  return {planned,skipped,channelIssues,allClients:skipped.length?0:cells.filter(row=>row.every(x=>x==='PASS')).length,cells,totals,
    posts:reports.reduce((s,r)=>s+r.requests,0),calls:reports.reduce((s,r)=>s+r.results.filter(x=>x.attempted).length,0),
    ok:!channelIssues.length&&reports.length===selected.length&&totals.passed===planned&&reports.every(r=>r.ok)}
}
export function markdown(data,en=false){
  const t=(a,b)=>en?b:a
  const {reports,summary:s}=data
  const names=reports.map(x=>titles[x.client])
  const labels={PASS:t('通过','Pass'),HIDDEN:t('工具不可见','Not visible'),SERVER:t('服务返回','Server result'),CLIENT:t('客户端回传','Client result'),BLOCKED:t('未执行','Blocked'),INTERRUPTED:t('中断','Interrupted')}
  const lines=['# '+t('多客户端业务验收','Multi-client checks'),'',
    t('通过 ','Passed ')+s.totals.passed+'/'+s.planned+' · '+s.calls+' '+t('次工具调用','tool calls')+' · '+s.posts+' HTTP POST','',
    t('同一份计划，按用例序号核对。客户端连接本地转发器，模型推理零次。','One plan in case order. Clients use a local relay with no model inference.'),'',
    '| '+[t('序号','Case'),...names].join(' | ')+' |','|'+['---:',...names.map(()=>'---')].join('|')+'|',
    ...s.cells.map((row,i)=>'| '+[i+1,...row.map(k=>labels[k])].join(' | ')+' |'),'',
    '| '+[t('客户端','Client'),t('版本','Version'),t('页数','Pages'),t('工具调用','Calls'),t('通过','Passed'),t('状态','Session')].join(' | ')+' |',
    '|---|---|---:|---:|---:|---|']
  for(const [i,r] of reports.entries()){
    lines.push('| '+[names[i],r.version??'—',r.clientPages+'/'+(r.scans[0]?.pages??'—'),r.results.filter(x=>x.attempted).length,
      r.results.filter(x=>status(x)==='PASS').length,r.completed?t('完成','Complete'):r.error].join(' | ')+' |')
  }
  lines.push('')
  const issues=reports.flatMap(r=>r.results.filter(x=>status(x)!=='PASS'||s.channelIssues.some(k=>k.case===x.case&&k.client===r.client)).map(x=>[titles[r.client],x]))
  if(issues.length){
    const show=c=>c?c.code+(c.failed?.length?' #'+c.failed.join(', #'):''):'—'
    lines.push('## '+t('逐项差异','Differences by case'),'',
      t('编号从 1 开始，# 后为该用例内的判据序号。— 表示未记录该通道。','Cases and rules start at 1. # identifies the rule within a case. A dash means the channel was not recorded.'),'',
      '| '+[t('客户端','Client'),t('用例','Case'),t('结构化','Structured'),t('文本','Text'),t('回传','Client result'),t('结论','Verdict')].join(' | ')+' |',
      '|---|---:|---|---|---|---|')
    for(const [name,x] of issues){
      const statusLabel=status(x)==='PASS'?t('文本异常','Text mismatch'):labels[status(x)]
      lines.push('| '+[name,x.case,show(x.source==='structuredContent'?x.server:null),show(x.source==='text'?x.server:x.serverText),show(x.client),statusLabel].join(' | ')+' |')
    }
    lines.push('')
  }
  if(s.channelIssues.length)lines.push(t('结构化和文本两份返回的判据结论不同，先核对服务序列化。涉及用例 ','Structured and text verdicts differ. Inspect server serialization for cases ')+[...new Set(s.channelIssues.map(x=>x.case))].join(', '),'')
  for(const r of reports)if(r.error==='OUTPUT_SCHEMA'){
    lines.push(t('输出定义校验中止','Output schema validation stopped')+' · '+titles[r.client]+' · '+t('用例 ','case ')+r.results.find(x=>x.client?.code==='OUTPUT_SCHEMA')?.case,'')
  }
  if(s.skipped.length)lines.push(t('停止后跳过 ','Skipped after stop ')+s.skipped.map(k=>titles[k]).join(' · '),'')
  if(s.totals.hidden)lines.push(t('工具不可见时没有发出该项请求。先对照客户端实际读取页数与上游目录页数，再看工具名。','Invisible tools received no calls. Compare pages read to total pages, then check tool names.'),'')
  if(s.totals.server)lines.push(t('服务结果不符。按 case 和 server.failed 序号检查原计划的业务判据。','Check the expected values by case and server.failed index.'),'')
  if(s.totals.client)lines.push(t('服务通过、客户端回传不符。核对结构化结果与文本块，再看客户端格式转换。','The server passed but client output differed. Compare structured results with text and client conversion.'),'')
  lines.push(t('页数为客户端已读页数与上游总页数。每次调用之前重新核对上游完整目录。','Pages show client pages read versus upstream pages. The relay checks the entire catalog before each call.'),'')
  return lines.join('\n')
}
