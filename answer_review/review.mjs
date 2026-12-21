// Browser and Node. No calls, model inference or transcript persistence.
import {validate} from '../agent_trial/compare.mjs'

const check=(ok,code='INVALID_RULES')=>{ if(!ok) throw Error(code) }
const object=v=>v!==null && typeof v==='object' && !Array.isArray(v)
const shape=(v,allowed)=>object(v)&&Object.keys(v).every(k=>allowed.includes(k))
const hash=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s)
const list=(v,max=16)=>Array.isArray(v)&&v.length>0&&v.length<=max
const exact=n=>Number.isSafeInteger(n)&&n>=0&&n<=32768
const normalize=s=>s.normalize('NFKC').toLowerCase().replaceAll('−','-').replace(/\s+/gu,' ').replace(/(?<=\p{Script=Han}) (?=\p{Script=Han})/gu,'').trim()
async function fingerprint(v){
  const stable=JSON.stringify(v,(_,x)=>object(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x)
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(stable))
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')
}

export async function template(document){
  const d=structuredClone(document)
  check(shape(d,['format','questions','planHash','catalogHash'])&&d.format==='mcp-selection/1'&&
    hash(d.planHash)&&hash(d.catalogHash)&&list(d.questions,30)&&d.questions.every(q=>
      shape(q,['id','text'])&&typeof q.id==='string'&&q.id.trim()&&q.id.length<=128&&
      typeof q.text==='string'&&q.text.trim().length>=2&&q.text.length<=1000),'INVALID_QUESTIONS')
  const rules=d.questions.map(({id})=>({id}))
  check(new Set(rules.map(r=>r.id)).size===rules.length,'INVALID_QUESTIONS')
  return {format:'answer-rules/1',basis:'independent',questionsHashes:[await fingerprint(d)],rules}
}

// Keep decimal comparisons exact, including values outside binary64.
function decimal(s){
  if(!/^[+-]?(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)(?:\.[0-9]+)?$/.test(s)) return null
  const [whole,fraction='']=s.replace(/^[+-]/,'').replaceAll(',','').split('.')
  const f=fraction.replace(/0+$/,'')
  const n=whole.replace(/^0+(?=\d)/,'')+(f?'.'+f:'')
  return (s.startsWith('-')&&n!=='0'?'-':'')+n
}
const word=c=>!!c&&/[a-z0-9_]/i.test(c)
function numbers(text){
  text=text.replace(/([负正]) *(?=\d)/g,(_,sign)=>sign==='负'?'-':'+')
  const result=[]
  let previousEnd=-1
  for(const m of text.matchAll(/(?:[+-] ?)?\d+(?:[.,]\d+)*/g)){
    const raw=m[0]
    const end=m.index+m[0].length
    const start=end-raw.length
    const before=text[start-1]
    if(word(before)||/[.+\-]/.test(before??'')) continue
    const grouped=previousEnd===start-1&&before===' '
    previousEnd=end
    if(grouped) continue
    const value=decimal(raw.replace(' ',''))
    if(value!==null) result.push({value,end:end+Number(text[end]===' ')})
  }
  return result
}

function aliases(v){
  check(list(v)&&v.every(s=>typeof s==='string'&&s.length<=128&&normalize(s).length))
  return [...new Set(v.map(normalize))].sort((a,b)=>b.length-a.length)
}
function at(text,start,term){
  return text.startsWith(term,start)&&!(word(term.at(-1))&&word(text[start+term.length]))
}
function hits(text,terms){
  let count=0,first=null
  for(let i=0;i<text.length;){
    const term=terms.find(t=>!(word(text[i-1])&&word(t[0]))&&at(text,i,t))
    if(!term){i++;continue}
    first??={start:i,end:i+term.length}
    count++
    i+=term.length
  }
  return {count,first}
}

function grade(rule,text){
  check(shape(rule,['id','require','forbid','order','counts','quantities']))
  for(const k of ['require','forbid','order','counts','quantities']) if(k in rule) check(list(rule[k]))
  const issues=[]
  const fail=(code,i)=>issues.push({code,index:i+1})
  const values=numbers(text)
  for(const [i,q] of (rule.quantities??[]).entries()){
    check(shape(q,['value','units','exact','orTerms','exclusive'])&&
      typeof q.value==='string'&&q.value.length<=128&&decimal(q.value)!==null)
    check(!('exact' in q)||(exact(q.exact)&&q.exact>0&&!('orTerms' in q)))
    check(!('exclusive' in q)||typeof q.exclusive==='boolean')
    const units=aliases(q.units)
    check(units.every(u=>!/^\d/.test(u)))
    const found=values.filter(n=>units.some(t=>at(text,n.end,t)))
    const expected=decimal(q.value)
    const matches=found.filter(n=>n.value===expected).length
    const substitute='orTerms' in q&&hits(text,aliases(q.orTerms)).count>0&&found.length===0
    if(!matches&&!substitute) fail('QUANTITY',i)
    else if(q.exact&&matches!==q.exact) fail('QUANTITY_COUNT',i)
    if(q.exclusive&&found.length>matches) fail('EXTRA_VALUE',i)
  }
  for(const [i,group] of (rule.require??[]).entries()) if(!hits(text,aliases(group)).count) fail('MISSING_TERM',i)
  if(rule.forbid) aliases(rule.forbid) // Validate all literals before evaluating.
  for(const [i,term] of (rule.forbid??[]).entries()) if(hits(text,[normalize(term)]).count) fail('FORBIDDEN',i)
  for(const [i,c] of (rule.counts??[]).entries()){
    check(shape(c,['terms','exact'])&&exact(c.exact))
    if(hits(text,aliases(c.terms)).count!==c.exact) fail('COUNT',i)
  }
  if(rule.order){
    check(rule.order.length>=2)
    let end=0
    for(const [i,group] of rule.order.entries()){
      const {first}=hits(text,aliases(group))
      if(!first) fail('MISSING_STEP',i)
      else if(first.start<end) fail('ORDER',i)
      else end=first.end
    }
  }
  check(rule.require||rule.quantities||rule.order||rule.counts?.some(x=>x.exact>0))
  return issues
}

const issued=new WeakSet()
export async function review(trial,questions,rules){
  let r
  try{ r=validate(structuredClone(trial)) }catch{ throw Error('INVALID_TRIAL') }
  const doc=structuredClone(questions),spec=structuredClone(rules)
  const expected=await template(doc)
  check(r.planHash===doc.planHash&&r.questionsHash===expected.questionsHashes[0]&&r.rows.length===doc.questions.length,'QUESTION_BINDING')
  check(shape(spec,['format','basis','questionsHashes','rules'])&&spec.format===expected.format&&
    ['independent','replay'].includes(spec.basis)&&list(spec.questionsHashes,32)&&spec.questionsHashes.every(hash)&&list(spec.rules,30))
  const byId=new Map(spec.rules.map(q=>[q?.id,q]))
  check(spec.questionsHashes.includes(r.questionsHash)&&spec.rules.length===r.rows.length&&
    doc.questions.every(q=>byId.has(q.id)),'RULE_BINDING')
  const rows=r.rows.map(({outcome,answer},i)=>{
    const ready=outcome==='EVIDENCE' // validate requires attempted, terminalMatch and both checks.
    const text=ready&&answer?normalize(answer.replace(/\*\*|`/g,'')):''
    const issues=grade(byId.get(doc.questions[i].id),text)
    const status=!ready?'NO_EVIDENCE':!text?'MISSING_ANSWER':issues.length?'FAIL':'PASS'
    return {case:i+1,outcome,status,issues:text?issues:[]}
  })
  const count=status=>rows.filter(x=>x.status===status).length
  const summary={total:rows.length,attempted:r.calls,evidence:r.evidence,passed:count('PASS'),
    failed:count('FAIL'),noEvidence:count('NO_EVIDENCE'),missingAnswer:count('MISSING_ANSWER')}
  const report={format:'answer-review/1',basis:spec.basis,client:r.client,summary,rows}
  function freeze(o){
    for(const v of Object.values(o)) if(typeof v==='object') freeze(v)
    return Object.freeze(o)
  }
  issued.add(freeze(report))
  return report
}

const labels={
  QUANTITY:['数字与单位不匹配','Missing quantity and unit pair'],
  QUANTITY_COUNT:['数值出现次数不符','Wrong quantity count'],
  EXTRA_VALUE:['同单位出现其他数值','Additional value in the same unit'],
  MISSING_TERM:['缺少必需概念','Required concept absent'],
  FORBIDDEN:['出现禁用概念','Forbidden concept'],
  COUNT:['词组出现次数不符','Wrong phrase count'],
  MISSING_STEP:['缺少顺序项','Missing sequence item'],
  ORDER:['首次出现次序不符','Wrong first occurrence order'],
  PASS:['通过','Pass'],FAIL:['未通过','Failed'],NO_EVIDENCE:['缺少完整调用证据','Incomplete call evidence'],
  MISSING_ANSWER:['缺少回答原文','Answer unavailable']
}
export function markdown(report,lang='zh'){
  check(issued.has(report)&&['zh','en'].includes(lang),'INVALID_REPORT')
  const {summary:s,client,rows,basis}=report
  const t=(zh,en)=>lang==='zh'?zh:en
  const label=code=>t(...labels[code])
  return [
    '# '+t('终端回答验收','Terminal answer review')+' · '+client,'',
    basis==='replay'?t('历史回放，规则在阅读结果后制定。','Replay with rules written after inspecting the results.'):t('独立规则评分','Independent rubric'),
    '',t('通过','Passed')+' '+s.passed+'/'+s.total+' · '+t('已调用','Attempted')+' '+s.attempted+
      ' · '+t('完整证据','Evidence')+' '+s.evidence+' · '+t('规则失败','Failed rubric')+' '+s.failed+
      ' · '+t('缺少原文','Missing answers')+' '+s.missingAnswer,'',
    t('| 题号 | 调用结果 | 回答 | 规则定位 |','| Case | Trial | Answer | Rule location |'),
    '| ---: | --- | --- | --- |',
    ...rows.map(x=>'| '+[x.case,x.outcome,label(x.status),x.issues.map(a=>label(a.code)+' #'+a.index).join(' · ')||'—'].join(' | ')+' |'),''
  ].join('\n')
}
