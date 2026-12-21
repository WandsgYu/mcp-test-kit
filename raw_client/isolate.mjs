import {execFile} from 'node:child_process'
import {mkdir,mkdtemp,realpath,rm,writeFile} from 'node:fs/promises'
import {dirname,join} from 'node:path'
import {promisify} from 'node:util'
import {check} from '../engine/transport.mjs'

import {createServer} from 'node:net'
import {once} from 'node:events'
const exec=promisify(execFile)
export function profile(home,ports,binary=process.execPath) {
  const q=JSON.stringify
  return `(version 1)
    (allow default)
    (deny file-read* file-write*)
    (allow file-read-metadata (subpath "/Applications") (subpath "/private/var") (subpath "/Library"))
    (allow file-read* (subpath "/private/var/db/timezone") (subpath "/System") (subpath "/usr/lib") (subpath "/usr/share") (subpath "/dev")
      (subpath "/private/etc") (subpath "/Library/Apple")
      (literal "/") (literal "/private") (literal "/private/tmp") (literal "/Applications")
      (literal ${q(binary)}) (subpath ${q(home)}))
    (allow file-write* (subpath ${q(home)}) (literal "/dev/null"))
    (deny process-exec)
    (allow process-exec (literal ${q(binary)}))
    (deny network*)
    ${ports.length===3?`(allow network-bind network-inbound (local ip "localhost:${ports[2]}"))`:''}
    ${ports.map(p=>`(allow network-outbound (remote ip "localhost:${p}"))`).join('\n')}
    (deny mach-lookup (global-name "com.apple.securityd"))`
}
export async function isolate(client,ports,remaining,fn) {
  check(process.platform==='darwin'&&process.versions.node.split('.')[0]==='24'&&!process.execPath.startsWith('/Users/'),'MAC_NODE_24_REQUIRED')
  const home=await realpath(await mkdtemp('/private/tmp/mcp-readonly-'))
  const pi=client==='pi',cwd=join(home,'workspace'),config=join(home,pi?'.pi/agent':'.codebuddy')
  const env={HOME:home,USERPROFILE:home,PATH:dirname(process.execPath),TMPDIR:home,PI_OFFLINE:'1',
    PI_CODING_AGENT_DIR:config,CODEBUDDY_CONFIG_DIR:config,DISABLE_TELEMETRY:'1',DISABLE_AUTOUPDATER:'1',
    CODEBUDDY_CODE_ISOLATE_CUSTOM_MODEL_SUBAGENTS:'1'}
  let rule=profile(home,ports)
  const run=async(...args)=>{
    const cmd=exec('/usr/bin/sandbox-exec',['-p',rule,process.execPath,...args],
      {env,cwd,timeout:remaining(),killSignal:'SIGKILL',maxBuffer:16*1024*1024})
    cmd.child.stdin.end()
    return (await cmd).stdout.trim()
  }
  try {
    await mkdir(cwd)
    await mkdir(config,{recursive:true})
    await exec('/bin/cp',['-cR',join(import.meta.dirname,'../client_lab/node_modules'),join(home,'node_modules')],{env,timeout:remaining()})
    const entry=join(home,'node_modules',pi?'@earendil-works/pi-coding-agent/dist/bundle/cli.js':'@tencent-ai/codebuddy-code/bin/codebuddy')
    const version=await run(entry,'--version')
    check(version===(pi?'1.10.0':'2.191.3'),'CLIENT_VERSION')
    async function cli(...args) {
      if(pi)return run(entry,...args)
      // WorkBuddy creates its own HTTP listener on 127.0.0.1:0. Assign a single
      // free port rather than letting the client reach arbitrary local services.
      const probe=createServer()
      probe.listen(0,'127.0.0.1')
      await once(probe,'listening')
      const port=probe.address().port
      await new Promise(resolve=>probe.close(resolve))
      rule=profile(home,[...ports,port])
      const prelude=join(home,'local-port.cjs')
      await writeFile(prelude,`const net=require('node:net')
const listen=net.Server.prototype.listen
net.Server.prototype.listen=function(...args){
  if(args[0]===0 && args[1]==='127.0.0.1')args[0]=${port}
  return listen.apply(this,args)
}`,{mode:0o600,flag:'wx'})
      return run('--require',prelude,entry,...args)
    }
    return await fn({version,run,cli,
      write:(key,data)=>writeFile(join(config,key),JSON.stringify(data),{mode:0o600,flag:'wx'})})
  } finally {
    await rm(home,{recursive:true,force:true,maxRetries:3})
  }
}

export async function launch(client,sandbox,url,baseUrl,maxTurns) {
  const {write,cli}=sandbox
  const prompt='Read the approved data using only the specified tool calls.'
  if(client==='pi') {
    await write('models.json',{providers:{lab:{baseUrl,api:'openai-completions',apiKey:'local-only',models:[{id:'scripted'}]}}})
    await write('mcp.json',{mcpServers:{lab:{url,exposure:'direct'}}})
    const result=await cli('--provider','lab','--model','scripted','--mode','json','--no-session','--tools','mcp__lab__*',prompt)
    const events=result.split('\n').map(line=>JSON.parse(line))
    const answer=events.findLast(e=>e.type==='message_end'&&e.message?.role==='assistant')
    check(events.at(-1).type==='agent_settled'&&answer?.message.content.some(p=>p.text==='Done'),'CLIENT_COMPLETION')
  } else {
    await write('models.json',{models:[{id:'scripted',name:'Local script',url:baseUrl+'/chat/completions',apiKey:'local-only',supportsToolCall:true}]})
    const result=await cli('--model','scripted','--output-format','json','--no-session-persistence',
      '--strict-mcp-config','--mcp-config',JSON.stringify({mcpServers:{lab:{type:'http',url}}}),
      '--tools','WaitForMcpServers,NoDefer(mcp__lab__*)','--allowedTools','mcp__lab',
      '--permission-mode','dontAsk','--max-turns',String(maxTurns),'-p',prompt)
    const final=JSON.parse(result).at(-1)
    check(final?.subtype==='success'&&final.result==='Done'&&!final.permission_denials?.length,'CLIENT_COMPLETION')
  }
}
