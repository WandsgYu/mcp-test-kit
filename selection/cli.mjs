import {parseArgs} from 'node:util'
import {lstatSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {program,evaluate,approve,InputError,requireInput,markdown} from './model.mjs'
import {createProvider} from '../llm_provider/index.mjs'
import {PlanError} from '../universal/plan.mjs'
import {DesignError} from '../design/drafts.mjs'

const read=path=>{
 const stat=lstatSync(path)
 requireInput(stat.isFile()&&stat.size<=8*1024*1024,'INPUT_SIZE')
 return JSON.parse(readFileSync(path,'utf8'))
}
const write=(file,data)=>writeFileSync(file,typeof data==='string'?data:JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600})
const help='route prepare SNAPSHOT PLAN --out QUESTIONS.json\nroute run SNAPSHOT PLAN QUESTIONS --port N --model NAME --out DIR --allow-local-model [--first-page]'
async function main(){
 const {positionals:a,values:v}=parseArgs({allowPositionals:true,options:{
  out:{type:'string'},port:{type:'string'},model:{type:'string'},'first-page':{type:'boolean'},
  'allow-local-model':{type:'boolean'},help:{type:'boolean'}
 }})
 if(!a.length||v.help){console.log(help);return 0}
 const prepare=a[0]==='prepare'
 requireInput(v.out&&(prepare?a.length===3:a[0]==='run'&&a.length===4),'USAGE')
 const setup=program(read(a[1]),read(a[2]))
 if(prepare){write(v.out,setup.template);return 0}
 requireInput(v['allow-local-model']&&/^[1-9]\d{3,4}$/.test(v.port)&&+v.port>=1024&&+v.port<=65535,'LOCAL_MODEL_REQUIRED')
 const document=read(a[3])
 approve(setup,document)
 const provider=createProvider({endpoint:'http://127.0.0.1:'+v.port+'/v1',model:v.model,
   maxRequests:document.questions.length,maxTokens:256,timeoutMs:30000})
 mkdirSync(v.out,{mode:0o700})
 const result=await evaluate(setup,document,provider,v['first-page'])
 write(join(v.out,'selection.json'),result)
 write(join(v.out,'selection.md'),markdown(result))
 console.log('Matched '+result.passed+'/'+result.rows.length+' · Model requests '+result.providerUsage.requests+' · MCP calls 0')
 return result.complete?(result.passed===result.rows.length?0:2):1
}
try{process.exitCode=await main()}catch(e){
 const known=e instanceof InputError||e instanceof DesignError||e instanceof PlanError||/^PROVIDER_[A-Z0-9_]+$/.test(e.message)
 console.error(known?e.message:e.code==='EEXIST'?'OUTPUT_EXISTS':'INVALID_INPUT')
 process.exitCode=1
}
