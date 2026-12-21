import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {review,template,markdown} from './review.mjs'
import {replay} from './replay.mjs'

const file=name=>new URL(name,import.meta.url)
const read=name=>JSON.parse(readFileSync(file(name),'utf8'))
const sample='../parcel_lab/evidence/'
const trial=read(sample+'fee-workbuddy.json')
const questions=read(sample+'fee-questions.json')
const rules=read('parcel.rules.json')
const quantity=(value,options={})=>({quantities:[{value,units:['g','grams','克'],...options}]})
async function single(answer,rule=quantity('1800')){
  const t=structuredClone(trial),s=structuredClone(rules)
  t.rows[0].answer=answer
  s.rules[0]={id:'P01',...rule}
  return (await review(t,questions,s)).rows[0]
}
for(const [answer,ok] of [
  ['1800克',true],['A7 1800g',true],['weight 1,800.00 grams',true],['+１８００．００Ｇ',true],
  ['18000克',false],['1800.0001 克',false],['-1800 g',false],['− 1,800克',false],
  ['A1800 g',false],['1800 gallons',false],['1800 kg',false],['1,80,0克',false],
  ['.1800 克',false],['0.1800克',false],['1e1800克',false],['1.2e+1800克',false],
  ['2 1800g',false],['1800',false],['1800gallon',false],['1800.0g',true]
]) test('quantity '+answer,async()=>assert.equal((await single(answer)).status,ok?'PASS':'FAIL'))
test('negative decimal and long integers compare exactly',async()=>{
  assert.equal((await single('−1,800.010克',quantity('-1800.01'))).status,'PASS')
  assert.equal((await single('9007199254740993克',quantity('9007199254740992'))).status,'FAIL')
  assert.equal((await single('0.000000000000000001克',quantity('0'))).status,'FAIL')
})
test('alternative zero phrase and same-unit conflicts',async()=>{
  const q=quantity('0',{orTerms:['不用补交'],exclusive:true})
  assert.equal((await single('不用补交',q)).status,'PASS')
  assert.equal((await single('不用补交 1g',q)).status,'FAIL')
  assert.equal((await single('0g or 18g',q)).issues[0].code,'EXTRA_VALUE')
})
test('count unit aliases',async()=>{
  assert.equal((await single('1800g 和 1,800克',quantity('1800',{exact:1}))).issues[0].code,'QUANTITY_COUNT')
  assert.equal((await single('1800g 和 1,800克',quantity('1800',{exact:2}))).status,'PASS')
})
test('count longest aliases and respect English word boundaries',async()=>{
  const rule={counts:[{terms:['车站','站','station'],exact:2}]}
  assert.equal((await single('车站 Station workstation',rule)).status,'PASS')
  assert.equal((await single('站 Station 车站',rule)).issues[0].code,'COUNT')
  assert.equal((await single('unpaid',{require:[['paid','已付']]})).status,'FAIL')
})
test('first occurrences in order with alternatives',async()=>{
  const rule={order:[['first','首站'],['last','终点']]}
  assert.equal((await single('首站 then LAST',rule)).status,'PASS')
  assert.equal((await single('LAST first last',rule)).issues[0].code,'ORDER')
  assert.equal((await single('last',rule)).issues[0].code,'MISSING_STEP')
})
test('forbidden concept despite correct quantity',async()=>{
  assert.equal((await single('金额为1800克',{...quantity('1800'),forbid:['金额']})).issues[0].code,'FORBIDDEN')
})
test('unattempted lucky answer never passes',async()=>{
  const t=read(sample+'fee-pi.json')
  for(const row of t.rows.filter(r=>!r.attempted)){
    row.answer=trial.rows[row.case-1].answer
    row.terminalMatch=true
  }
  const r=await review(t,questions,rules)
  assert.equal(r.summary.noEvidence,4)
  assert.equal(r.summary.passed,6)
  assert.ok(r.rows.filter(x=>x.outcome!=='EVIDENCE').every(x=>x.status==='NO_EVIDENCE'&&!x.issues.length))
})
test('server validation failures never pass',async()=>{
  const t=structuredClone(trial)
  t.rows[0].outcome='SERVER_CHECK'
  t.rows[0].server={code:'FAIL'}
  t.evidence--
  assert.equal((await review(t,questions,rules)).rows[0].status,'NO_EVIDENCE')
})
test('missing answer not graded',async()=>{
  const t=structuredClone(trial)
  delete t.rows[0].answer
  t.rows[1].answer='   '
  assert.equal((await review(t,questions,rules)).summary.missingAnswer,2)
})
test('refuse invalid trial, drift and partial rules',async()=>{
  await assert.rejects(review({...trial,calls:1},questions,rules),/INVALID_TRIAL/)
  await assert.rejects(review({...trial,planHash:'e'.repeat(64)},questions,rules),/QUESTION_BINDING/)
  const d=structuredClone(questions)
  d.questions.reverse()
  await assert.rejects(review(trial,d,rules),/QUESTION_BINDING/)
  await assert.rejects(review(trial,questions,{...rules,questionsHashes:['f'.repeat(64)]}),/RULE_BINDING/)
  await assert.rejects(review(trial,questions,{...rules,rules:rules.rules.slice(1)}),/RULE_BINDING/)
  const wrong=structuredClone(rules)
  wrong.rules[0].id='P02'
  await assert.rejects(review(trial,questions,wrong),/RULE_BINDING/)
})
test('rules use ID, never list position',async()=>{
  assert.deepEqual(await review(trial,questions,rules),await review(trial,questions,{...rules,rules:rules.rules.toReversed()}))
})
test('empty, negative-only, numeric JSON, unknown fields and malformed rules rejected',async()=>{
  const empty=await template(questions)
  assert.deepEqual(empty.questionsHashes,[trial.questionsHash])
  await assert.rejects(review(trial,questions,empty),/INVALID_RULES/)
  for(const item of [{forbid:['x']},quantity(1800),quantity('1e3'),{require:[[' ']]},{counts:[{terms:['a'],exact:0}]},
    {require:[['x']],unrecognized:true},{order:[['first']]},{quantities:[{value:'1',units:[]}]}])
    await assert.rejects(single('x',item),/INVALID_RULES/)
})
test('output privacy, immutable reports and no untrusted Markdown',async()=>{
  const t=structuredClone(trial)
  t.rows[0].answer='1260 克 SECRET'
  t.rows[0].rounds[0].model='PRIVATE'
  const r=await review(t,questions,rules)
  for(const out of [JSON.stringify(r),markdown(r,'en'),markdown(r,'zh')])
    assert.doesNotMatch(out,/SECRET|PRIVATE|1260|P01|快递|结算金额|6f077dd6/)
  assert.throws(()=>{r.rows[0].status='SECRET'})
  assert.throws(()=>markdown({...r,client:'SECRET'}),/INVALID_REPORT/)
})
test('replay matches saved output and manual findings',async()=>{
  const r=await replay()
  assert.deepEqual(r,read('evidence.json'))
  assert.deepEqual(r.summary,{total:60,attempted:40,evidence:40,passed:37,failed:3,noEvidence:20,missingAnswer:0,manualPassed:37})
  assert.deepEqual(r.differences,[])
})
test('CLI binary statuses and sanitized errors',()=>{
  const cli=(...argv)=>spawnSync(process.execPath,['cli.mjs',...argv],{cwd:file('.'),encoding:'utf8'})
  const a=cli('template',sample+'fee-questions.json')
  assert.equal(a.status,0)
  assert.equal(JSON.parse(a.stdout).rules.length,10)
  const b=cli(sample+'fee-workbuddy.json',sample+'fee-questions.json','parcel.rules.json','--json')
  assert.equal(b.status,1)
  assert.equal(JSON.parse(b.stdout).summary.passed,8)
  const c=cli('PRIVATE','PRIVATE','PRIVATE')
  assert.equal(c.status,2)
  assert.doesNotMatch(c.stderr,/PRIVATE/)
})
test('Chinese signs, common inline formatting and spacing',async()=>{
  assert.equal((await single('负 1,800 克')).status,'FAIL')
  assert.equal((await single('负1800克',quantity('-1800'))).status,'PASS')
  assert.equal((await single('**1,800** `g`')).status,'PASS')
  assert.equal((await single('结算 金额为1800克',{...quantity('1800'),forbid:['结算金额']})).status,'FAIL')
})
