#!/usr/bin/env node
import {parseArgs} from 'node:util'
import {lstatSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {review,ReviewError} from './review.mjs'
import {markdown} from './render.mjs'

const help='node catalog_review/cli.mjs [SNAPSHOT.json | --demo] [--lang zh|en] [--json] [--out NEW_DIR]'
function main() {
  const {positionals,values:v}=parseArgs({allowPositionals:true,options:{
    demo:{type:'boolean'},json:{type:'boolean'},lang:{type:'string',default:'zh'},out:{type:'string'},help:{type:'boolean',short:'h'}
  }})
  if(v.help){console.log(help);return}
  if(positionals.length!==(v.demo?0:1)||!['zh','en'].includes(v.lang)||v.out==='')throw new ReviewError(help)
  const path=v.demo?new URL('./demo.json',import.meta.url):positionals[0]
  const f=lstatSync(path)
  if(!f.isFile() || f.size>8*1024*1024)throw new ReviewError('FILE_LIMIT')
  const report=review(JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(readFileSync(path))))
  const json=JSON.stringify(report,null,2)+'\n',md=markdown(report,v.lang)
  if(v.out) {
    mkdirSync(v.out,{mode:0o700})
    writeFileSync(join(v.out,'review.json'),json,{mode:0o600,flag:'wx'})
    writeFileSync(join(v.out,'review.md'),md,{mode:0o600,flag:'wx'})
  }
  process.stdout.write(v.json?json:md)
}
try {main()} catch(e) {
  console.error(e instanceof ReviewError?e.message:'Check the local JSON snapshot and choose an unused output directory.')
  process.exitCode=2
}
