#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { readFile, mkdir, writeFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { run } from './runner.mjs'
import { validate, baseline, PlanError } from './plan.mjs'
import { markdown } from './report.mjs'

const help = 'node universal/run.mjs PLAN.json [--baseline REPORT.json] [--out NEW_DIR] [--token-env NAME]'
async function json(path) {
  if ((await stat(path)).size > 2*1024*1024) throw new PlanError('Plan or baseline exceeds 2 MiB.')
  return JSON.parse(await readFile(path,'utf8'))
}
async function main() {
  let plan,previous,token,out
  try {
    const { values,positionals } = parseArgs({ allowPositionals:true, options:{
      baseline:{type:'string'},out:{type:'string'},'token-env':{type:'string'},help:{type:'boolean',short:'h'}
    }})
    if (values.help) { console.log(help); return 0 }
    if (positionals.length !== 1 || Object.values(values).includes('')) throw new PlanError(help)
    plan = await json(positionals[0])
    validate(plan)
    if (values.baseline) {
      previous = await json(values.baseline)
      baseline(previous,plan)
    }
    if (values['token-env']) {
      token = process.env[values['token-env']]
      if (!token || !/^[!-~]+$/.test(token)) throw new PlanError('Missing or invalid bearer token.')
    }
    out = values.out
    if (!out) {
      const root = fileURLToPath(new URL('./runs/',import.meta.url))
      await mkdir(root,{recursive:true,mode:0o700})
      out = join(root,crypto.randomUUID())
    }
    await mkdir(out,{mode:0o700})
  } catch (e) {
    console.error(e instanceof PlanError ? e.message : 'Check JSON inputs and choose an unused output directory. '+help)
    return 2
  }
  const report = await run(plan,{token,previous})
  const files = {
    'report.json':JSON.stringify(report,null,2)+'\n',
    'report.md':markdown(report),
    'Fix.md':markdown(report,true),
    'events.jsonl':report.steps.map(s => JSON.stringify({runId:report.runId,...s})).join('\n')+'\n'
  }
  for (const [name,content] of Object.entries(files)) await writeFile(join(out,name),content,{flag:'wx',mode:0o600})
  console.log(files['report.md'])
  console.log('Reports',out)
  return report.ok ? 0 : 1
}
process.exitCode = await main().catch(() => { console.error('Run or evidence write failed.'); return 2 })
