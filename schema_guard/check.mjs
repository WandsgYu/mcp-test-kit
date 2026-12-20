import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

export class GuardError extends Error {}
export const limits={catalogBytes:2*1024*1024,callsBytes:2*1024*1024,pages:100,tools:256,calls:200,depth:48,nodes:100000,timeoutMs:10000}
export function check(ok,code) { if(!ok) throw new GuardError(code) }

// Keep schema compilation and all input handling in a disposable child. Never forward
// AJV messages, stderr, file names, tool names or field values to the report.
export function checkFiles(catalog,calls,tool) {
  check(typeof catalog==='string' && Buffer.byteLength(catalog)<=limits.catalogBytes,'CATALOG_LIMIT')
  check(typeof calls==='string' && Buffer.byteLength(calls)<=limits.callsBytes,'CALLS_LIMIT')
  const worker=fileURLToPath(new URL('./worker.mjs',import.meta.url))
  const env=Object.fromEntries(['SystemRoot','SYSTEMROOT','WINDIR'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
  const result=spawnSync(process.execPath,['--max-old-space-size=96','--stack-size=1024',worker],{
    input:JSON.stringify({catalog,calls,tool}),encoding:'utf8',env,timeout:limits.timeoutMs,killSignal:'SIGKILL',
    maxBuffer:1024*1024,windowsHide:true
  })
  check(result.error?.code!=='ETIMEDOUT','VALIDATION_TIMEOUT')
  check(result.status===0,'WORKER_UNAVAILABLE')
  let report
  try {report=JSON.parse(result.stdout)} catch {throw new GuardError('WORKER_UNAVAILABLE')}
  if (report.error) throw new GuardError(report.error)
  return report
}
