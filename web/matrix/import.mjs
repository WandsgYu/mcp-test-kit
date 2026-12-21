import {summarize,titles} from './summary.mjs'

function requireThat(valid){
  if(!valid)throw Error('MATRIX')
}
function count(x,limit){
  requireThat(Number.isInteger(x)&&x>=0&&x<=limit)
  return x
}
function checkChannel(x){
  if(x===undefined)return
  requireThat(['OK','ASSERTION','NO_TEXT','CLIENT_FORMAT','AMBIGUOUS_TEXT','TOOL_ERROR','OUTPUT_SCHEMA'].includes(x.code))
  if(x.code==='OK'||x.code==='ASSERTION'){
    requireThat(Array.isArray(x.failed)&&x.failed.length<=30&&x.failed.every((v,i)=>count(v,30)>0&&(!i||v>x.failed[i-1])))
    requireThat((x.failed.length===0)===(x.code==='OK'))
    return {code:x.code,failed:x.failed}
  }
  return {code:x.code}
}
function result(x,index,error){
  const {attempted,visible}=x
  const code=visible&&!x.client&&x.code===error&&typeof error==='string'?'NOT_RETURNED':x.code
  requireThat(x.case===index+1&&typeof attempted==='boolean'&&[null,true,false].includes(visible))
  const server=checkChannel(x.server),serverText=checkChannel(x.serverText),client=checkChannel(x.client)
  if(!attempted)requireThat(!server&&!client&&!serverText&&code===(visible===false?'NOT_VISIBLE':visible?'NOT_RETURNED':'BLOCKED'))
  else{
    requireThat(visible===true)
    const expected=server&&client?(server.code==='OK'?client.code:'SERVER_'+server.code):'NOT_RETURNED'
    requireThat(code===expected)
  }
  requireThat(!serverText||x.source==='structuredContent')
  return {case:x.case,attempted,visible,code,server,serverText,client,source:['structuredContent','text'].includes(x.source)?x.source:null}
}
function stamp(value){
  requireThat(typeof value==='string'&&new Date(value).toISOString()===value)
  return value
}
export function readMatrix(data){
  const {selected,planHash}=data
  requireThat(data.format==='mcp-local-matrix/1'&&typeof planHash==='string'&&/^[a-f0-9]{64}$/.test(planHash))
  requireThat(Array.isArray(selected)&&selected.length>0&&selected.length<=5&&new Set(selected).size===selected.length&&selected.every(k=>typeof k==='string'&&Object.hasOwn(titles,k)))
  requireThat(Array.isArray(data.reports)&&data.reports.length>0&&data.reports.length<=selected.length)
  const size=count(data.reports[0].results.length,30)
  requireThat(size>0&&data.maxCalls===size*selected.length)
  const reports=data.reports.map((r,i)=>{
    const {client,version,completed,ok}=r
    requireThat(r.planHash===planHash&&client===selected[i]&&typeof completed==='boolean'&&typeof ok==='boolean')
    requireThat(version===undefined||typeof version==='string'&&/^\d+\.\d+\.\d+[a-zA-Z0-9.-]{0,32}$/.test(version))
    requireThat(Array.isArray(r.results)&&r.results.length===size)
    const results=r.results.map((x,i)=>result(x,i,r.error))
    requireThat(ok===(completed&&results.every(x=>x.code==='OK')))
    if(completed)requireThat(results.every(x=>x.code==='NOT_VISIBLE'||x.client))
    const pages=count(r.scans[0]?.pages??0,100)
    const error=['OUTPUT_SCHEMA','BUDGET','TIMEOUT','POST_LIMIT','CALL_LIMIT','CLIENT_REQUIRED','SDK_REQUIRED','PYTHON_REQUIRED','DRIVER'].includes(r.error)?r.error:'STOPPED'
    return {client,version,completed,ok,results,error,startedAt:stamp(r.startedAt),requests:count(r.requests,20000),clientPages:count(r.clientPages,pages),scans:pages?[{pages}]:[]}
  })
  const summary=summarize(reports,selected,size)
  requireThat(summary.posts<=count(data.maxPosts,20000)&&summary.posts>=summary.calls)
  for(const k of Object.keys(summary))requireThat(JSON.stringify(summary[k])===JSON.stringify(data.summary[k]))
  return {startedAt:stamp(data.startedAt),reports,selected,summary}
}
