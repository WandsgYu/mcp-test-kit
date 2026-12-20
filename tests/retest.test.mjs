import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {read,compare,brief} from '../web/retest/model.mjs'
const raw=name=>readFileSync(new URL('../web/retest/'+name+'.json',import.meta.url),'utf8')
const [a,b,c]=['normal','faulty','restored'].map(x=>read(raw(x)))
test('compare two real synthetic runs, retaining field names but not values',()=>{
 const x=compare(a,b)
 assert.equal(x.rows.filter(r=>r.regression).length,5)
 assert.equal(x.rows.filter(r=>r.changed).length,1)
 assert.match(brief(x),/unit/)
 assert.doesNotMatch(brief(x),/72150|千克/)
 assert.match(brief(compare(b,c)),/恢复 5 项，当前失败 0 项/)
 assert.equal(brief(compare(b,c),true).match(/Recovered\./g).length,5)
 assert.equal(compare(b,c).rows.filter(r=>r.recovery).length,5)
})
test('reject ordering errors, incompatible and missing cases',()=>{
 assert.throws(()=>compare(a,a),/SAME_RUN/)
 assert.throws(()=>compare(b,a),/ORDER/)
 assert.throws(()=>compare(a,{...b,rows:b.rows.slice(1)}),/PLAN/)
 assert.throws(()=>compare(a,{...b,planHash:'f'.repeat(64)}),/PLAN/)
})
test('reject incomplete, unsafe and non-finite report fields',()=>{
 for(const patch of [{tool:'[link](https://bad)'},{ms:-1},{status:'BLOCKED'},{id:'a\nb'}]){
  const r=JSON.parse(raw('normal'))
  Object.assign(r.results[0],patch)
  assert.throws(()=>read(JSON.stringify(r)))
 }
})
