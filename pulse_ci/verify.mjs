import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const versions={codex:'0.179.0',claude:'2.1.353',sdk:'1.30.0',pi:'1.10.0',workbuddy:'2.191.3'}
const rows=readFileSync(new URL('./archive/50706231412.jsonl',import.meta.url),'utf8').trim().split('\n').map(s=>JSON.parse(s))
assert.equal(rows.length,30)
for(const os of ['win32','linux','darwin'])for(const [client,version] of Object.entries(versions)){
 let start=0
 for(const layout of ['paged','single']){
   const row=rows.find(x=>x.os===os&&x.client===client&&x.layout===layout)
   const {release,time}=row
   assert.ok(Date.parse(time)>start)
   start=Date.parse(time)
   assert.equal(time,new Date(time).toISOString())
   assert.match(release,/^[.\da-z-]{4,25}$/)
   const matched=client!=='workbuddy'||layout==='single'
   const trace=[['initialize',client==='codex'?'2025-06-18':'2025-11-25'],['notifications/initialized',null],['tools/list',1]]
   if(layout==='paged'&&matched)trace.push(['tools/list',2])
   if(matched)trace.push(['tools/call','read_probe_code'])
   assert.deepEqual(row,{os,client,layout,version,release,time,matched,trace,stage:'complete',node:'v24.24.0',arch:os==='darwin'?'arm64':'x64',visible:matched?2:1})
 }
}
for(const key of ['paged','single']){
 const group=rows.filter(x=>x.layout===key)
 console.log(key,group.filter(x=>x.matched).length,'/',group.length)
}
