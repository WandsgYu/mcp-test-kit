import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {cases,result,values} from './fixture.mjs'
const clients={codex:'0.179.0',claude:'2.1.353',sdk:'1.30.0',pi:'1.10.0',workbuddy:'2.191.3'}
const systems={ubuntu:'linux',macos:'darwin',windows:'win32'}
const allowed=['server/discover','initialize','notifications/initialized','ping','tools/list','resources/list','resources/templates/list','prompts/list','tools/call']
const load=path=>readFileSync(path,'utf8').trim().split('\n').map(JSON.parse)
const base=import.meta.dirname

export function verify(rows,local=false){
 const seen=new Set()
 for(const row of rows){
   const {client,mode,started,os,arch,release,node,environment,observedAt,ms,sent,version,trace,received}=row
   assert.deepEqual(row,{client,mode,started,os,arch,release,node,environment,observedAt,ms,sent,version,trace,received})
   assert.ok(Object.hasOwn(clients,client)&&Object.hasOwn(cases,mode))
   assert.ok((local?['darwin']:Object.values(systems)).includes(os))
   assert.equal(environment,local?'local':'github-hosted')
   assert.equal(new Date(started).toISOString(),started)
   assert.ok(Number.isSafeInteger(ms)&&ms>0&&ms<120000)
   assert.match(release,/^[0-9a-zA-Z_.+-]{1,80}$/)
   assert.match(node,/^v24\.\d+\.\d+$/)
   assert.equal(arch,os==='darwin'?'arm64':'x64')
   assert.equal(version,local&&client==='codex'?'0.179.0-alpha.5.1':clients[client])
   const direct=['codex','sdk'].includes(client)
   assert.equal(observedAt,direct?client==='sdk'?'sdk-result':'app-server':'model-request')
   assert.ok(trace.every(method=>allowed.includes(method)))
   assert.deepEqual(trace.filter(x=>['initialize','notifications/initialized','tools/list','tools/call'].includes(x)),
    ['initialize','notifications/initialized','tools/list','tools/call'])
   assert.deepEqual(sent,values(result(mode)))
   if(direct)assert.deepEqual(received,sent)
   else assert.deepEqual(received,{text:client==='claude'?sent.structured:sent.text,structured:null})
   const id=[os,client,mode].join('/')
   assert.ok(!seen.has(id))
   seen.add(id)
 }
 assert.equal(seen.size,local?25:75)
 return rows
}
export function assemble(dir){
 const rows=[]
 for(const [platform,os] of Object.entries(systems)){
   for(const client of Object.keys(clients)){
     const part=load(join(dir,'stock-'+client+'-'+platform+'-latest','result.jsonl'))
     assert.ok(part.every(x=>x.client===client&&x.os===os))
     assert.deepEqual(part.map(x=>x.mode),Object.keys(cases))
     rows.push(...part)
   }
 }
 return verify(rows)
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const local=verify(load(join(base,'mac-local.jsonl')),true)
 const target=join(base,'hosted.jsonl')
 if(process.argv[2]){
   const rows=assemble(process.argv[2])
   writeFileSync(target,rows.map(x=>JSON.stringify(x)).join('\n')+'\n',{flag:'wx'})
 }
 const hosted=verify(load(target))
 console.log({local:local.length,hosted:hosted.length,calls:local.length+hosted.length})
}
