import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'

export function verify(report) {
  assert.equal(report.sdk,'1.32.3')
  assert.equal(report.runs.length,4)
  assert.equal(report.previousHandshakes.length,8)
  for (const transport of ['stdio','http']) {
    for(const mode of ['normal','faulty']) {
      const r=report.runs.find(x=>x.transport===transport && x.mode===mode)
      assert.equal(r.offered,'2025-11-25')
      assert.equal(r.negotiated,r.offered)
      assert.deepEqual(r.initialized,{method:'notifications/initialized',paramsAbsent:true,idAbsent:true})
      assert.deepEqual(r.pages.map(page=>page.length),[4,4])
      assert.equal(new Set(r.pages.flat()).size,8)
      assert.equal(r.outputSchemas,8)
      assert.equal(r.calls.length,11)
      assert.equal(r.ping,true)
      const call=phase=>r.calls.find(c=>c.phase===phase)
      const faulty=mode==='faulty'
      for(const c of r.calls) {
        if(c.structuredContent)assert.equal(c.textMatches,true)
        if(c.phase==='days_0'||c.phase==='days_8') {
          assert.equal(c.serverCode,-32602)
          assert.equal(c.sdkCode,-32602)
          assert.equal(c.outcome,'SERVER_RPC_ERROR')
        } else if (!faulty) {
          assert.equal(c.outcome,'VALID')
          assert.equal(c.outputSchemaValid,true)
        }
      }
      for(const phase of ['execution_error','execution_error_page_1']) {
        assert.equal(call(phase).toolError,faulty)
        assert.equal(call(phase).sdk,faulty?'TOOL_ERROR':'RETURNED')
      }
      for (const phase of ['days_1','days_7','C01','C03']) {
        assert.equal(call(phase).sdk,'RETURNED')
        assert.equal(call(phase).outputSchemaValid,true)
        assert.equal(call(phase).checks[0].ok,!faulty)
      }
      for(const phase of ['after_page_1','C02','after_page_1_again']) {
        const c=call(phase)
        assert.equal(c.name,'get_inventory')
        assert.deepEqual(c.args,{})
        assert.deepEqual(c.structuredContent,call('C02').structuredContent)
        assert.equal(c.outputSchemaValid,!faulty)
        if(faulty && phase!=='C02') {
          assert.equal(c.sdk,'REJECTED')
          assert.equal(c.sdkCode,-32602)
          assert.equal(c.serverCode,undefined)
          assert.equal(c.outcome,'CLIENT_REJECTION')
        } else assert.equal(c.sdk,'RETURNED')
      }
      assert.equal(call('C02').checks[0].ok,!faulty)
      assert.equal(call('C02').outcome,faulty?'INVALID_OUTPUT':'VALID')
      if(transport==='http') {
        assert.equal(r.http.find(h=>h.rpc==='notifications/initialized').status,202)
        assert.equal(r.http.find(h=>h.method==='GET').status,405)
        assert.ok(r.http.filter(h=>h.rpc==='tools/call').every(h=>h.status===200 && h.protocol===r.negotiated))
      }
    }
    for(const offered of ['2025-06-18','2025-03-26']) {
      for(const paramsAbsent of [true,false]) {
        const h=report.previousHandshakes.find(x=>x.transport===transport&&x.offered===offered&&x.initialized.paramsAbsent===paramsAbsent)
        assert.equal(h.negotiated,offered==='2025-03-26'?'2025-11-25':offered)
        assert.equal(h.unsolicited,0)
        assert.equal(h.initialized.idAbsent,true)
        assert.equal(h.ping,true)
        assert.equal(h.firstPage,4)
        if(transport==='http')assert.equal(h.http.find(x=>x.rpc==='notifications/initialized').status,202)
      }
    }
  }
  return true
}

export function equivalent(a,b) {
  const facts=r=>JSON.parse(JSON.stringify({sdk:r.sdk,runs:r.runs,previous:r.previousHandshakes},(key,value)=>key==='ms'?undefined:value))
  return isDeepStrictEqual(facts(a),facts(b))
}
