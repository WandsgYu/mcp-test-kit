import {parseArgs} from 'node:util'
import {writeFileSync} from 'node:fs'
import {parse,read} from '../consent_review/review.mjs'
import {validate} from '../universal/plan.mjs'
import {fingerprint} from '../engine/probe.mjs'
import {brief} from '../web/business/brief.mjs'

const help='node mcptest.mjs repair --config PLAN.json --report REPORT.json --out NEW.md [--examples] [--en]'
try{
  const {values:v}=parseArgs({options:{config:{type:'string'},report:{type:'string'},out:{type:'string'},examples:{type:'boolean'},en:{type:'boolean'},help:{type:'boolean'}}})
  if(v.help)console.log(help)
  else{
    if(!v.config||!v.report||!v.out?.endsWith('.md'))throw Error('USAGE')
    const plan=parse(read(v.config))
    validate(plan)
    const text=await brief(plan,parse(read(v.report)),fingerprint,v)
    writeFileSync(v.out,text,{mode:0o600,flag:'wx'})
    console.log(v.examples?'Private brief includes arguments and expected values. Review it locally.':'Repair brief saved. Keep the matching plan and report local.')
  }
}catch(e){
  console.error(e.message==='CLEAN'?'No failed cases.':e.code==='EEXIST'?'Choose a new .md file.':
    e.message==='USAGE'?help:'Use a complete report and its original validated plan. Check case and evidence references.')
  process.exitCode=2
}
