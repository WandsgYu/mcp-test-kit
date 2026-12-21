#!/usr/bin/env node
import {parseArgs} from 'node:util'
import {parse,read} from '../consent_review/review.mjs'
import {review,template,markdown} from './review.mjs'

let english=false
const input=file=>parse(read(file))
try{
  const {values,positionals:args}=parseArgs({allowPositionals:true,options:{
    lang:{type:'string',default:'zh'},json:{type:'boolean'},help:{type:'boolean'}
  }})
  english=values.lang==='en'
  if(values.help){
    console.log('node answer_review/cli.mjs template QUESTIONS.json\nnode answer_review/cli.mjs TRIAL.json QUESTIONS.json RULES.json [--lang zh|en] [--json]')
  }else if(args.length===2&&args[0]==='template'){
    console.log(JSON.stringify(await template(input(args[1])),null,2))
  }else{
    if(args.length!==3||!['zh','en'].includes(values.lang)) throw Error()
    const report=await review(...args.map(input))
    process.stdout.write(values.json?JSON.stringify(report,null,2)+'\n':markdown(report,values.lang))
    if(report.summary.passed!==report.summary.total) process.exitCode=1
  }
}catch(e){
  const codes=['INVALID_RULES','INVALID_TRIAL','INVALID_QUESTIONS','QUESTION_BINDING','RULE_BINDING']
  console.error((codes.includes(e?.message)?e.message:'INVALID_INPUT')+
    (english?' · Check local inputs and --help':' · 请检查本地输入和 --help'))
  process.exitCode=2
}
