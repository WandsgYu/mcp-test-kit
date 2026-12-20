import { parseArgs } from 'node:util'
import { lstatSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { draft, localProvider, program } from './writer.mjs'

function load(path) {
  const stat=lstatSync(path)
  if(!stat.isFile()||stat.size>8*1024*1024)throw Error('BAD_INPUT')
  return JSON.parse(readFileSync(path,'utf8'))
}

async function main() {
  const {positionals,values}=parseArgs({allowPositionals:true,options:{
    port:{type:'string'},model:{type:'string'},out:{type:'string'},'allow-local-model':{type:'boolean'},help:{type:'boolean'}
  }})
  if(values.help){
    console.log('node case_writer/cli.mjs SNAPSHOT PLAN --model NAME --port PORT --allow-local-model --out NEW_DIRECTORY')
    return 0
  }
  if(!values['allow-local-model']||positionals.length!==2||!values.out||!values.model)throw Error('CHECK_ARGUMENTS')
  const setup=program(load(positionals[0]),load(positionals[1]))
  const provider=localProvider({authorized:values['allow-local-model'],port:values.port,model:values.model,count:setup.plan.cases.length})
  mkdirSync(values.out,{mode:0o700})
  const {document,report}=await draft(setup,provider)
  for (const [file,data] of [['questions.json',document],['usage.json',report]]) {
    writeFileSync(join(values.out,file),JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600})
  }
  console.log('Drafted '+report.drafted+'/'+report.rows.length+' · Local requests '+report.usage.requests+' · MCP calls 0')
  return report.complete?0:report.rows.some(r=>r.status==='ERROR')?1:2
}
try {process.exitCode=await main()} catch (error) {
  const known=['LOCAL_MODEL_REQUIRED','CHECK_ARGUMENTS','PROVIDER_MODEL_NAME','BOUND_PLAN_REQUIRED']
  console.error(error.code==='EEXIST'?'OUTPUT_EXISTS':known.includes(error.message)?error.message:'INVALID_INPUT')
  process.exitCode=1
}
