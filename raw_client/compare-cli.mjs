import {parseArgs} from 'node:util'
import {lstatSync} from 'node:fs'
import {read,parse} from '../consent_review/review.mjs'
import {compare,markdown} from './compare.mjs'

export function compareFiles(args) {
  const {positionals:p,values:v}=parseArgs({args,allowPositionals:true,options:{
    lang:{type:'string',default:'zh'},json:{type:'boolean'},help:{type:'boolean'}
  }})
  if(v.help)return console.log('node raw_client/cli.mjs compare PI.json WB.json | PAIR.jsonl [--lang zh|en] [--json]')
  try {
    if(![1,2].includes(p.length)||!['zh','en'].includes(v.lang))throw Error()
    const text=p.map(path=>{
      if(lstatSync(path).size>256*1024)throw Error()
      return read(path)
    })
    const reports=(p.length===1?text[0].trim().split(/\r?\n/):text).map(parse)
    const output=compare(reports)
    process.stdout.write(v.json?JSON.stringify(output,null,2)+'\n':markdown(output,v.lang))
    if(output.summary.bothPassed!==output.summary.total)process.exitCode=1
  } catch(e) {
    console.error(/^[A-Z_]{3,40}$/.test(e?.code??'')&&e.message===e.code?e.code:'CHECK_REPORT_FILES')
    process.exitCode=2
  }
}
