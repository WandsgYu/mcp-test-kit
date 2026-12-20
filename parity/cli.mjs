import { draft } from './draft.mjs'
import { parseArgs } from 'node:util'
import { readFileSync,lstatSync } from 'node:fs'
import { compare,markdown,ParityError } from './compare.mjs'

function load(path) {
  if(typeof path==='string'&&/^(?:[\\/]{2}|[a-z][a-z0-9+.-]*:\/\/)/i.test(path))throw new ParityError('LOCAL_FILE_REQUIRED')
  const stat=lstatSync(path)
  if(!stat.isFile()||stat.size>1024*1024)throw new ParityError('INPUT_SIZE')
  return new TextDecoder('utf-8',{fatal:true}).decode(readFileSync(path))
}
function main() {
  const {values:v}=parseArgs({options:{
    auto:{type:'boolean'},map:{type:'string'},web:{type:'string'},api:{type:'string'},mcp:{type:'string'},
    json:{type:'boolean'},en:{type:'boolean'},demo:{type:'boolean'},help:{type:'boolean'}
  }})
  if(v.help) {
    console.log('node parity/cli.mjs (--map MAP | --auto) --api API --mcp MCP [--web WEB] [--json | --en]\nnode parity/cli.mjs --demo')
    return 0
  }
  if(v.demo)for(const key of ['map','web','api','mcp']) {
    if(v[key]!==undefined)throw new ParityError('MIXED_INPUT')
    v[key]=new URL('./example/'+key+'.json',import.meta.url)
  }
  if(!!v.map===!!v.auto)throw new ParityError('MAP_REQUIRED')
  const inputs={}
  for(const key of ['web','api','mcp'])if(v[key]!==undefined)inputs[key]=load(v[key])
  const r=compare(v.auto?draft(inputs):load(v.map),inputs)
  process.stdout.write(v.json?JSON.stringify(r,null,2)+'\n':markdown(r,v.en?'en':'zh'))
  if(r.passed===r.total)return 0
  if(r.rows.some(row=>['DIFFERENT','BASELINE_CONFLICT','MCP_DEVIATION'].includes(row.status)))return 1
  return 3
}
try {process.exitCode=main()}catch(err){
  console.error(err instanceof ParityError?err.message:'INPUT_ERROR')
  process.exitCode=2
}
