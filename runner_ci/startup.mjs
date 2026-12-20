// Hosted Mac diagnostics for the synthetic trial. No MCP or model requests.
import {isolate} from '../raw_client/isolate.mjs'
import {hosted} from './run.mjs'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
assert(hosted(process.env)&&process.platform==='darwin')
const dir=mkdtempSync(join(tmpdir(),'mcp-cli-'))
try {
 const entry=join(import.meta.dirname,'../client_lab/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js')
 const env={HOME:dir,USERPROFILE:dir,PI_CODING_AGENT_DIR:dir,PI_OFFLINE:'1',PATH:'/usr/bin:/bin',TMPDIR:dir}
 const version=execFileSync(process.execPath,[entry,'--version'],{cwd:dir,env,stdio:'pipe',timeout:20000})
 console.log('Temporary home',version.toString().trim()==='1.10.0')
} catch { console.log('Temporary home version unavailable') }
finally{rmSync(dir,{recursive:true,force:true})}
try {
 await isolate('pi',[],()=>30000,async ({version})=>console.log('Isolated version',version==='1.10.0'))
} catch(e) {
 const text=String(e.stderr||'')
 const diagnostic=text.split('\n').filter(s=>/^(?:Error|TypeError|RangeError|SyntaxError|ReferenceError|[a-z]+: (?:error|fatal))/.test(s)).slice(0,3)
 console.log('Hosted startup',typeof e.code==='number'?e.code:null,e.signal||'none',text.length)
 for(const line of diagnostic)console.log('Startup reason',line.replace(/\/Users\/[^/]+/g,'/HOME').slice(0,400))
}
