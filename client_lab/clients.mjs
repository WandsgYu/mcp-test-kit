import { execFile } from 'node:child_process'
import { constants } from 'node:fs'
import { cp, mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir, release } from 'node:os'
import { join, dirname } from 'node:path'
import { promisify } from 'node:util'
import { replay, scripted, summarize } from './loopback.mjs'

const profile = `(version 1)
(allow default)
(deny file-read* file-write* (subpath "/Users"))
(deny network*)
(allow network-bind network-inbound (local ip "localhost:*"))
(allow network-outbound (remote ip "localhost:*"))
(deny mach-lookup (global-name "com.apple.securityd"))`
const run = promisify(execFile)
const clients = [
  ['pi','1.10.0','@earendil-works/pi-coding-agent/dist/bundle/cli.js'],
  ['workbuddy-code','2.191.3','@tencent-ai/codebuddy-code/bin/codebuddy']
]

async function measure(root,pages,[client,version,entry]) {
  const home = await mkdtemp(join(root,'user-'))
  const cwd = join(home,'project')
  const pi = client==='pi'
  const config = join(home,pi?'.pi/agent':'.codebuddy')
  await mkdir(cwd)
  await mkdir(config,{recursive:true})
  const log={pages:[],blocked:0,rounds:[]}
  const endpoint=await replay(pages,log)
  const model=await scripted(log)
  const env={
    PATH:[dirname(process.execPath),'/usr/bin','/bin'].join(':'), HOME:home, USERPROFILE:home,
    TMPDIR:home, PI_OFFLINE:'1', PI_CODING_AGENT_DIR:config, CODEBUDDY_CONFIG_DIR:config,
    DISABLE_AUTOUPDATER:'1',DISABLE_TELEMETRY:'1',CODEBUDDY_CODE_ISOLATE_CUSTOM_MODEL_SUBAGENTS:'1'
  }
  const cli=async (...args)=>{
    const cmd=run('/usr/bin/sandbox-exec',['-p',profile,process.execPath,join(root,'node_modules',entry),...args],
      {cwd,env,timeout:40000,killSignal:'SIGKILL',maxBuffer:4*1024*1024})
    cmd.child.stdin.end()
    return (await cmd).stdout.trim()
  }
  try {
    if (await cli('--version')!==version) throw Error('unexpected-version')
    const url = endpoint.url+'/mcp'
    const baseUrl = model.url+'/v1'
    const write=(file,obj)=>writeFile(join(config,file),JSON.stringify(obj))
    if (pi) {
      await write('models.json',{providers:{lab:{baseUrl,api:'openai-completions',apiKey:'local-only',models:[{id:'scripted'}]}}})
      await write('mcp.json',{mcpServers:{lab:{url,exposure:'direct'}}})
      const result=await cli('--provider','lab','--model','scripted','--mode','json','--no-session','--tools','mcp__lab__*','Read catalog.')
      if (JSON.parse(result.split('\n').at(-1)).type!=='agent_settled') throw Error('no-completion')
    } else {
      await write('models.json',{models:[{id:'scripted',name:'Local script',url:baseUrl+'/chat/completions',apiKey:'local-only',supportsToolCall:true}]})
      const result=await cli('--model','scripted','--output-format','json','--no-session-persistence',
        '--strict-mcp-config','--mcp-config',JSON.stringify({mcpServers:{lab:{type:'http',url}}}),
        '--tools','WaitForMcpServers,NoDefer(mcp__lab__*)','--permission-mode','dontAsk','--max-turns','1','-p','Read catalog.')
      if (JSON.parse(result).at(-1).subtype!=='success') throw Error('no-completion')
    }
    if (log.blocked||log.rounds.length!==1) throw Error('unsafe-or-ambiguous')
    return {timestamp:new Date().toISOString(),client,version,os:process.platform,release:release(),
      arch:process.arch,node:process.version,mode:pi?'direct':'NoDefer',
      requestedPages:log.pages,blockedCalls:log.blocked,...summarize(pages,log.rounds[0])}
  } finally { endpoint.close(); model.close() }
}

export async function measureCatalogs(catalogs) {
  if (process.platform!=='darwin'||process.execPath.startsWith('/Users/')) throw Error('mac-required')
  const root=await realpath(await mkdtemp(join(tmpdir(),'catalog-lab-')))
  try {
    if(root.startsWith('/Users/')) throw Error('mac-required')
    await cp(join(import.meta.dirname,'node_modules'),join(root,'node_modules'),
      {recursive:true,mode:constants.COPYFILE_FICLONE,filter:path=>!path.endsWith('/.bin')})
    const groups=[]
    for (const pages of catalogs) {
      const rows=[]
      for (const client of clients) rows.push(await measure(root,pages,client))
      groups.push(rows)
    }
    return groups
  } finally {
    await rm(root,{recursive:true,force:true,maxRetries:3})
  }
}
