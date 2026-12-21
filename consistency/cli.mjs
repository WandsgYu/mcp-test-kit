#!/usr/bin/env node
import {parseArgs} from 'node:util'
import {lstatSync,readFileSync} from 'node:fs'
import {checkConsistency,markdown} from './check.mjs'

const maxBytes=1024*1024
async function input(file) {
  let bytes
  if(file==='-') {
    if(process.stdin.isTTY)throw Error()
    const chunks=[]
    let n=0
    for await(const part of process.stdin) {
      n+=part.length
      if(n>maxBytes)throw Error()
      chunks.push(part)
    }
    bytes=Buffer.concat(chunks)
  } else {
    const info=lstatSync(file)
    if(!info.isFile()||info.size>maxBytes)throw Error()
    bytes=readFileSync(file)
  }
  return new TextDecoder('utf8',{fatal:true}).decode(bytes)
}
try {
  const {positionals:p,values:v}=parseArgs({allowPositionals:true,options:{
    json:{type:'boolean'},lang:{type:'string',default:'zh'},'local-paths':{type:'boolean'},help:{type:'boolean',short:'h'}
  }})
  if(v.help)console.log('node consistency/cli.mjs FILE.json|- [--json] [--lang zh|en] [--local-paths]')
  else {
    if(p.length!==1||!['zh','en'].includes(v.lang))throw Error()
    const options={localPaths:v['local-paths']===true}
    const report=checkConsistency(await input(p[0]),options)
    process.stdout.write(v.json?JSON.stringify(report,null,2)+'\n':markdown(report,v.lang,options))
    process.exitCode={PASS:0,FAIL:1,INVALID:2,REVIEW:3}[report.gate]
  }
} catch {
  console.error('Check the file, UTF-8, size and input options. See --help.')
  process.exitCode=2
}
