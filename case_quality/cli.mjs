#!/usr/bin/env node
import {parseArgs} from 'node:util'
import {lstatSync} from 'node:fs'
import {read,parse} from '../consent_review/review.mjs'
import {review,markdown} from './review.mjs'

try {
  const {positionals:paths,values:v}=parseArgs({allowPositionals:true,options:{
    json:{type:'boolean'},lang:{type:'string',default:'zh'},help:{type:'boolean',short:'h'}
  }})
  if(v.help)console.log('node mcptest.mjs quality PLAN.json [--lang zh|en] [--json]')
  else {
    if(paths.length!==1||!['zh','en'].includes(v.lang)||lstatSync(paths[0]).size>2097152)throw Error()
    const report=review(parse(read(paths[0])))
    process.stdout.write(v.json?JSON.stringify(report,null,2)+'\n':markdown(report,v.lang))
    if(report.findings.some(x=>['IMPOSSIBLE_RULE','GROUP_CONFLICT','CONFLICT'].includes(x.code)))process.exitCode=1
  }
} catch {
  console.error('Check the local v2 plan and input options. See --help.')
  process.exitCode=2
}
