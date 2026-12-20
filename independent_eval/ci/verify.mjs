import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {verify,equivalent} from '../verify.mjs'
const read=file=>readFileSync(new URL(file,import.meta.url),'utf8')
const sha=file=>createHash('sha256').update(read(file).replaceAll('\r\n','\n')).digest('hex')
let calls=0,handshakes=0
for(const [dir,os] of [['windows','win32'],['macos','darwin'],['ubuntu','linux']]){
 let first
 for(let i=1;i<=3;i++){
   const raw=read('./'+dir+'/round-'+i+'.json')
   assert(!/\/Users|\/home|\\\\Users|Bearer|https?:|@gmail/i.test(raw))
   const report=JSON.parse(raw)
   verify(report)
   assert.equal(report.platform,os)
   assert.equal(report.fixtureSha256,sha('../../acceptance/server.mjs'))
   assert.equal(report.sampleSha256,sha('../../monitor/example/plan.json'))
   first??=report
   assert.ok(equivalent(first,report))
   calls+=report.runs.reduce((n,r)=>n+r.calls.length,0)
   handshakes+=report.previousHandshakes.length
 }
 console.log(dir,first.node,first.arch,first.sdk)
}
assert.equal(calls,396)
assert.equal(handshakes,72)
console.log({calls,handshakes})
