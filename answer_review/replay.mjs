#!/usr/bin/env node
import {parseArgs} from 'node:util'
import {pathToFileURL} from 'node:url'
import {parse,read} from '../consent_review/review.mjs'
import {review} from './review.mjs'

const source=file=>read(new URL('../parcel_lab/'+file,import.meta.url))
const data=file=>parse(source('evidence/'+file+'.json'))
const marks={'✓':'PASS','×':'WRONG_TOOL','—':'NO_CALL','△':'WRONG_CONCEPT'}
const groups=['short','specific','fee'],clients=['pi','workbuddy']
function manualTable(){
  const table=new Map()
  for(const [,id,pi,wb] of source('README.md').matchAll(/^\| (P\d\d) \| [^|]+\| ([✓×—△ ]+)\| ([✓×—△ ]+)\|/gm)){
    const grades=[pi,wb].map(row=>row.trim().split(/\s+/).map(v=>marks[v]))
    if(table.has(id)||grades.some(list=>list.length!==3||list.some(x=>!x))) throw Error('MANUAL_DATA')
    table.set(id,grades)
  }
  if(table.size!==10) throw Error('MANUAL_DATA')
  return table
}

export async function replay(){
  const manual=manualTable()
  const rubric=parse(read(new URL('./parcel.rules.json',import.meta.url)))
  if(rubric.basis!=='replay') throw Error('REPLAY_REQUIRED')
  const rows=[],runs=[]
  for(const [g,group] of groups.entries()){
    const doc=data(group+'-questions')
    for(const [c,client] of clients.entries()){
      const r=await review(data(group+'-'+client),doc,rubric)
      if(r.client!==client||r.rows.length!==10) throw Error('SOURCE')
      const graded=r.rows.map((row,i)=>{
        const original=manual.get(doc.questions[i].id)[c][g]
        const verdict=row.status==='NO_EVIDENCE'?row.outcome:
          row.status==='FAIL'&&row.issues.some(x=>x.code==='FORBIDDEN')?'WRONG_CONCEPT':row.status
        return {group,client,...row,manual:original,disagreement:verdict!==original}
      })
      rows.push(...graded)
      runs.push({group,client,...r.summary,manualPassed:graded.filter(x=>x.manual==='PASS').length})
    }
  }
  const summary={}
  for(const key of ['total','attempted','evidence','passed','failed','noEvidence','missingAnswer','manualPassed'])
    summary[key]=runs.reduce((acc,r)=>acc+r[key],0)
  return {format:'parcel-answer-replay/1',basis:'replay',summary,runs,rows,
    differences:rows.filter(x=>x.disagreement).map(({group,client,case:n})=>({group,client,case:n}))}
}

function display(report,en){
  const t=(zh,us)=>en?us:zh
  const {summary:s,runs,rows,differences}=report
  return [
    '# '+t('包裹实验历史回放','Parcel trial replay'),'',
    t('先阅读历史结果，再编写规则。复用原始调用与回答记录，未重新运行模型。','Rules were written after reading these results. Original calls and answers were replayed offline.'),
    '',t('完整调用证据','Complete evidence')+' '+s.evidence+'/'+s.total+' · '+t('规则通过','Passed rubric')+' '+s.passed+'/'+s.total+
      ' · '+t('原手审通过','Manual pass')+' '+s.manualPassed+'/'+s.total+' · '+t('逐项差异','Disagreements')+' '+differences.length,'',
    t('| 题组 | 客户端 | 题数 | 完整证据 | 规则通过 | 原手审通过 |','| Set | Client | Cases | Evidence | Rubric pass | Manual pass |'),
    '| --- | --- | ---: | ---: | ---: | ---: |',
    ...runs.map(x=>'| '+[x.group,x.client,x.total,x.evidence,x.passed,x.manualPassed].join(' | ')+' |'),'',
    '## '+t('有证据但评分未通过，以及所有手审差异','Failed answers with evidence and all manual disagreements'),'',
    t('| 题组 | 客户端 | 题号 | 原手审 | 调用 | 评分 | 原因 | 差异 |','| Set | Client | Case | Manual | Trial | Rubric | Reasons | Disagreement |'),
    '| --- | --- | ---: | --- | --- | --- | --- | --- |',
    ...rows.filter(x=>x.disagreement||x.status==='FAIL'||x.status==='MISSING_ANSWER').map(x=>
      '| '+[x.group,x.client,x.case,x.manual,x.outcome,x.status,x.issues.map(y=>y.code+' #'+y.index).join(', ')||'—',x.disagreement?t('有','Yes'):t('无','No')].join(' | ')+' |'),''
  ].join('\n')
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const {values}=parseArgs({options:{json:{type:'boolean'},lang:{type:'string',default:'zh'}}})
    if(!['zh','en'].includes(values.lang)) throw Error()
    const report=await replay()
    process.stdout.write(values.json?JSON.stringify(report,null,2)+'\n':display(report,values.lang==='en'))
  }catch{
    console.error('REPLAY_INPUT_ERROR')
    process.exitCode=2
  }
}
