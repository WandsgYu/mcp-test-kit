import { createInterface } from 'node:readline'
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pack, report, restore, validate, requireValid } from './catalog.mjs'

const limit=16*1024*1024
function read(path) {
  const info=statSync(path)
  requireValid(info.isFile() && info.size<=limit)
  return readFileSync(path,'utf8')
}
const json = path=>JSON.parse(read(path))
const dir = path=>mkdirSync(path,{mode:0o700})
function write(path,value) {
  const body = typeof value==='string' ? value : JSON.stringify(value,null,2)+'\n'
  requireValid(Buffer.byteLength(body)<=limit)
  writeFileSync(path,body,{flag:'wx',mode:0o600})
}

async function replay(catalog,version) {
  const pageSize=Math.max(32,Math.ceil(catalog[version].tools.length/100))
  const versions=['2025-11-25','2025-06-18','2025-03-26','2024-11-05']
  const tools=catalog[version].tools.map(t=>({...t,description:'Offline schema replay only. No tool execution.'}))
  const input=createInterface({input:process.stdin,crlfDelay:Infinity})
  for await (const line of input) {
    const send = obj=>console.log(JSON.stringify({jsonrpc:'2.0',...obj}))
    let msg
    try {msg=JSON.parse(line)} catch {send({id:null,error:{code:-32700,message:'Parse error'}}); continue}
    if (msg?.jsonrpc!=='2.0' || typeof msg.method!=='string') {
      send({id:null,error:{code:-32600,message:'Invalid request'}})
      continue
    }
    const {id,method,params}=msg
    if (id===undefined) continue
    const ok=result=>send({id,result})
    const fail=(code,message)=>send({id,error:{code,message}})
    if(method==='initialize') {
      ok({protocolVersion:versions.includes(params?.protocolVersion)?params.protocolVersion:versions[0],
        capabilities:{tools:{}},serverInfo:{name:'offline-schema-replay-'+version,version:'1.0.0'},
        instructions:'Simulated discovery. All tool calls are disabled.'})
    } else if(method==='ping') ok({})
    else if(method==='tools/list') {
      const cursor=params?.cursor
      const start=cursor===undefined ? 0 : Number(cursor)
      if (cursor!==undefined && (String(start)!==cursor || !Number.isInteger(start) || start<=0 || start>=tools.length || start%pageSize)) {
        fail(-32602,'Invalid cursor')
        continue
      }
      const end=start+pageSize
      ok({tools:tools.slice(start,end),...(end<tools.length?{nextCursor:String(end)}:{})})
    } else if(method==='tools/call') {
      ok({isError:true,content:[{type:'text',text:'OFFLINE_SCHEMA_REPLAY: execution disabled.'}]})
    } else fail(-32601,'Method not found')
  }
}

async function main([action,...args]) {
  if(action==='pack' && [3,4].includes(args.length)) {
    const [a,b,out,old]=args
    const {share,local}=pack(json(a),json(b),old?json(old):undefined)
    dir(out)
    dir(join(out,'private'))
    dir(join(out,'share'))
    write(join(out,'private','names.json'),local)
    write(join(out,'share','changes.md'),report(share))
    write(join(out,'share','catalog.json'),share)
    console.log('Created share/catalog.json and share/changes.md. Keep private/names.json local.')
  } else if(action==='restore' && args.length===3) {
    write(args[2],restore(json(args[0]),read(args[1])))
  } else if(action==='replay' && args.length===2 && ['before','after'].includes(args[1])) {
    const data=json(args[0])
    validate(data)
    await replay(data,args[1])
  } else if(action==='report' && args.length===2) {
    const data=json(args[0])
    validate(data)
    write(args[1],report(data))
  } else throw Error('usage')
}

main(process.argv.slice(2)).catch(()=>{
  console.error('Check format, successful snapshots, matching mapping, 16 MiB limit and unused output paths. See onboarding/README.md.')
  process.exitCode=2
})
