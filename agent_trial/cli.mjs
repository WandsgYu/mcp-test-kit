import {parseArgs} from 'node:util'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {parse,read} from '../consent_review/review.mjs'
import {Failure,check} from '../engine/transport.mjs'
import {evaluate,prepare} from './run.mjs'

const help='trial pi|workbuddy SNAPSHOT PLAN QUESTIONS --endpoint EXACT_URL --model NAME --port N --authorize-read-only --allow-local-model --public-fixtures --max-calls N --max-posts N --out NEW_FOLDER [--merge-pages] [--save-answers]'
async function main(){
 const {positionals:a,values:v}=parseArgs({allowPositionals:true,options:Object.fromEntries([
   ...['model','port','endpoint','max-calls','max-posts','out'].map(k=>[k,{type:'string'}]),
   ...['authorize-read-only','allow-local-model','public-fixtures','merge-pages','save-answers','help'].map(k=>[k,{type:'boolean'}])
 ])})
 if(v.help||!a.length){console.log(help);return 0}
 check(v.out&&a.length===4&&process.platform==='darwin'&&process.versions.node.startsWith('24.'),'MAC_NODE24_OR_USAGE')
 const [snapshot,plan,document]=a.slice(1).map(p=>parse(read(p)))
 const options={client:a[0],endpoint:v.endpoint,port:Number(v.port),model:v.model,maxPosts:Number(v['max-posts']),maxCalls:Number(v['max-calls']),
  authorized:v['authorize-read-only'],local:v['allow-local-model'],publicFixtures:v['public-fixtures'],merge:v['merge-pages'],answers:v['save-answers']}
 prepare(snapshot,plan,document,options)
 mkdirSync(v.out,{mode:0o700})
 const save=(file,data)=>writeFileSync(join(v.out,file),JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600})
 const report=await evaluate(snapshot,plan,document,options,row=>{
   save('case-'+row.case+'.json',row)
   console.log(row.case,row.outcome,row.error??'',row.requests,row.rounds.length)
 })
 save('report.json',report)
 console.log('Evidence '+report.evidence+'/'+report.maxCalls+' · Tool calls '+report.calls+' · POST '+report.posts+' · Model requests '+report.usage.requests)
 return !report.completed?1:report.evidence===report.maxCalls?0:2
}
try{process.exitCode=await main()}catch(e){
 console.error(e instanceof Failure?e.message:e.code==='EEXIST'?'OUTPUT_EXISTS':'INVALID_INPUT')
 process.exitCode=1
}
