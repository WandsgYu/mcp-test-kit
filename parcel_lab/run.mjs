import {serve,explicit} from './fixture.mjs'
import {cases as original} from './cases.mjs'
import * as holdout from './holdout.mjs'
import {fingerprint} from '../engine/probe.mjs'
import {readFileSync} from 'node:fs'
import {inspect} from '../engine/inspect.mjs'
import {bindCatalog} from '../universal/binding.mjs'
import {program} from '../selection/model.mjs'
import {evaluate,prepare} from '../agent_trial/run.mjs'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'

const [folder,flag]=process.argv.slice(2)
assert.ok(folder&&['--prepare','--synthetic-local-model'].includes(flag)&&process.argv.length===4)
mkdirSync(folder,{mode:0o700})
const save=(key,value)=>writeFileSync(join(folder,key+'.json'),JSON.stringify(value,null,2)+'\n',{mode:0o600,flag:'wx'})
const fresh=process.env.PARCEL_STUDY==='holdout'
const cases=fresh?holdout.cases:original
const named=fresh||process.env.PARCEL_STUDY==='fee'
const server=await serve(named,fresh?holdout.batch:undefined)
try{
 for(const variant of fresh?['holdout']:named?['fee']:['short','specific']){
   if(variant!=='short')server.revise()
   const snapshot=await inspect({url:server.url})
   assert.ok(snapshot.ok)
   const {protocol,tools}=snapshot
   const plan={version:2,endpoint:server.url,authorizeReadOnly:true,
     binding:bindCatalog(protocol,snapshot.server,tools.map(t=>[t.name,t.definitionHash])),
     allowedTools:tools.map(t=>t.name).sort(),budgetMs:60000,timeoutMs:4000,
     cases:cases.map(([,tool,args,path,equals],i)=>({id:'P'+String(i+1).padStart(2,'0'),tool:named?explicit(tool):tool,args,expect:[{path,equals}]}))}
   const document=program(snapshot,plan).template
   document.questions.forEach((q,i)=>q.text=cases[i][0])
   save(variant+'-snapshot',snapshot)
   save(variant+'-plan',plan)
   save(variant+'-questions',document)
   if(fresh){
     const base=JSON.parse(readFileSync(new URL('../answer_review/parcel.rules.json',import.meta.url)))
     save('holdout-rules',holdout.rubric(base,fingerprint(document)))
   }
   for(const client of ['pi','workbuddy']){
     const opts={client,endpoint:server.url,model:'qwen-local',port:9166,maxPosts:50,maxCalls:10,
       authorized:true,local:true,publicFixtures:true,answers:true}
     prepare(snapshot,plan,document,opts)
     if(flag==='--prepare')continue
     const start=server.calls.length
     const result=await evaluate(snapshot,plan,document,opts,row=>{
       save(variant+'-'+client+'-'+row.case,row)
       console.log(variant,client,row.case,row.outcome,row.error??'',row.proposed?.join('+')??'-')
     })
     save(variant+'-'+client,result)
     save(variant+'-'+client+'-calls',server.calls.slice(start))
     assert.equal(result.calls,server.calls.length-start)
     assert.ok(result.completed)
   }
 }
}finally{server.close()}
