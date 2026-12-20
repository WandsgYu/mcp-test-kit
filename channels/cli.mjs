#!/usr/bin/env node
import {createReadStream} from 'node:fs'
import {checkChannels} from './check.mjs'

async function main() {
  const args=process.argv.slice(2)
  if (args.length>1 || ['--help','-h'].includes(args[0])) {
    console.log('node channels/cli.mjs [RESULT.json]  ·  omit the file to read stdin')
    return args.length>1?2:0
  }
  const source=args.length ? createReadStream(args[0]) : process.stdin
  source.setEncoding('utf8')
  let raw=''
  for await(const part of source) {
    raw+=part
    if (raw.length>1024*1024) break
  }
  const result=checkChannels(raw)
  console.log(JSON.stringify(result,null,2))
  return {MATCH:0,DIFFERENT:1,INVALID:2,INCONCLUSIVE:3}[result.status]
}
process.exitCode=await main().catch(()=>{console.error('Unable to read input.');return 2})
