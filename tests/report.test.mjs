import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {html,repair,reviewEvidence} from '../web/business/report.mjs'
const get=path=>JSON.parse(readFileSync(new URL('../'+path+'.json',import.meta.url)))
test('render browser and CLI records with no remote assets or active script',()=>{
 for(const name of ['monitor/example/browser','monitor/example/cli','web/retest/faulty']){
   const r=get(name)
   r.endpoint='https://example.invalid/private-data'
   r.steps[0].extra='not-a-public-field'
   const s=html(r,{en:true})
   assert.match(s,/Content-Security-Policy/)
   assert.doesNotMatch(s,/not-a-public-field|https?:|<script|\sonclick=/)
   assert.match(s,/get_duration/)
   const hidden=html(r,{anonymous:true})
   assert.ok(!hidden.includes(r.planHash)&&!hidden.includes(r.runId))
   assert.doesNotMatch(hidden,/get_duration|\.value|queued/)
 }
})
test('offline repair brief maps failures to the case and step',()=>{
 const r=get('web/retest/faulty')
 const text=repair(r)
 assert.match(text,/results\[0\] · steps\[4\]/)
 assert.match(text,/cases\[0\].expect\[\d+\] → unit/)
 assert.match(text,/目录|工具定义/)
 assert.doesNotMatch(text,/72150|千克/)
})
test('inconsistent totals and untrusted executable content are rejected',()=>{
 for(const change of [r=>r.results[0].tool='<b>',r=>r.results[0].assertions[0].path='</body>',r=>r.counts.PASS++,r=>r.ok=true,r=>r.calls++,r=>r.results[0].step=0]){
   const r=get('web/retest/faulty')
   change(r)
   assert.throws(()=>reviewEvidence(r))
 }
})
test('matched retest reports preserve changes and remove unrecognized codes in anonymous mode',()=>{
 const before=get('web/retest/normal')
 const r=get('web/retest/faulty')
 r.results[0].code='CLIENT_CODE_SECRET'
 const page=html(r,{before,anonymous:true,en:true})
 assert.match(page,/PASS → FAIL/)
 assert.match(page,/Regressed<strong>5/)
 assert.doesNotMatch(page,/CLIENT_CODE_SECRET|get_duration/)
 assert.throws(()=>html(before,{before:r}),/ORDER/)
})
