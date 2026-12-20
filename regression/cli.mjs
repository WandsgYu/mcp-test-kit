#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { summarize,HistoryError } from './model.mjs'
import { markdown } from './render.mjs'

const help='node regression/cli.mjs --out NEW_DIR [--demo | REPORT.json ...]'
async function main() {
  const {values,positionals}=parseArgs({allowPositionals:true, options:{out:{type:'string'},demo:{type:'boolean'},help:{type:'boolean',short:'h'}}})
  if(values.help) return console.log(help)
  if(!values.out || (values.demo && positionals.length)) throw new HistoryError(help)
  const files=values.demo?['normal','faulty','restored'].map(name=>new URL('../web/retest/'+name+'.json',import.meta.url)):positionals
  if(!files.length || files.length>1000) throw new HistoryError('REPORT_COUNT')
  const inputs=[]
  let bytes=0
  for(const [i,path] of files.entries()) {
    try {
      const f=await stat(path)
      bytes+=f.size
      if(!f.isFile() || f.size>2*1024*1024 || bytes>64*1024*1024) throw new HistoryError('INPUT_LIMIT')
      inputs.push(JSON.parse(await readFile(path,'utf8')))
    } catch(e) {
      throw new HistoryError('Input #'+(i+1)+' · '+(e instanceof HistoryError?e.message:'UNREADABLE_JSON'))
    }
  }
  const report=summarize(inputs)
  await mkdir(values.out,{mode:0o700})
  for(const [name,text] of [['trend.md',markdown(report)],['trend.json',JSON.stringify(report,null,2)+'\n']]) {
    await writeFile(join(values.out,name),text,{mode:0o600,flag:'wx'})
  }
  console.log(report.runs+' runs · '+report.groups.length+' plans · '+report.duplicates+' duplicates · trend.md / trend.json')
}
main().catch(e=>{
  console.error(e instanceof HistoryError ? e.message : 'Check options and select a new output directory. '+help)
  process.exitCode=2
})
