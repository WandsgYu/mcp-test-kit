#!/usr/bin/env node
import { mkdir,readFile,stat,writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DesignError,draft,overview,select,requireValid } from './drafts.mjs'
import { compile,verify } from './compile.mjs'
import { PlanError } from '../universal/plan.mjs'

const help=`Offline design · Node.js 22+
  node design/cli.mjs draft SNAPSHOT.json NEW_DIR
  node design/cli.mjs select DRAFT.json NEW_REVIEW.json C001 [C002 ...]
  node design/cli.mjs compile CURRENT.json DRAFT.json REVIEW.json NEW_DIR
  node design/cli.mjs verify MANIFEST.json REPORT.json`
async function load(path) {
  requireValid((await stat(path)).size<=16*1024*1024,'FILE_TOO_LARGE')
  return JSON.parse(await readFile(path,'utf8'))
}
async function save(path,value) {
  const text=typeof value==='string'?value:JSON.stringify(value,null,2)+'\n'
  requireValid(Buffer.byteLength(text)<=16*1024*1024,'FILE_TOO_LARGE')
  await writeFile(path,text,{flag:'wx',mode:0o600})
}
async function main([action,...args]) {
  if (['--help','-h'].includes(action)) return console.log(help)
  if (action==='draft' && args.length===2) {
    const [file,out]=args
    const document=draft(await load(file))
    await mkdir(out,{mode:0o700})
    await save(join(out,'draft.json'),document)
    await save(join(out,'review.md'),overview(document))
    console.log(document.cases.length,'drafts · no authorization · offline')
  } else if (action==='select' && args.length>=3) {
    const [file,out,...ids]=args
    await save(out,select(await load(file),ids))
    console.log(ids.length,'selected · supply independent expectations and explicit authorization')
  } else if (action==='compile' && args.length===4) {
    const [snapshot,file,review,out]=args
    const {plan,manifest}=compile(await load(snapshot),await load(file),await load(review))
    await mkdir(out,{mode:0o700})
    await save(join(out,'manifest.json'),manifest)
    await save(join(out,'plan.json'),plan)
    console.log(plan.cases.length,'approved · plan SHA-256',manifest.planHash)
  } else if (action==='verify' && args.length===2) {
    const result=verify(await load(args[0]),await load(args[1]))
    console.log(result.approvedCalls,'authorized calls matched ·',result.passed,'business checks passed')
    if (result.passed!==result.approvedCalls) process.exitCode=1
  } else throw new DesignError(help)
}
main(process.argv.slice(2)).catch(error=>{
  console.error(error instanceof DesignError || error instanceof PlanError ? error.message :
    'Check JSON files and choose a new writable destination. Existing outputs are preserved.')
  process.exitCode=2
})
