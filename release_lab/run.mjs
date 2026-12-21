import {execFile} from 'node:child_process'
import {mkdtemp,readFile,rm,mkdir,writeFile} from 'node:fs/promises'
import {join,dirname,delimiter} from 'node:path'
import {promisify} from 'node:util'
import {tmpdir,release} from 'node:os'
import {replay,scripted,summarize} from '../client_lab/loopback.mjs'
import assert from 'node:assert/strict'

const env=process.env
const group=env.RELEASE_GROUP
const followup=env.GITHUB_WORKFLOW==='October installation replay'
assert.equal(process.argv.length,2)
assert.ok(env.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY==='WandsgYu/mcp-test-kit'&&
  env.GITHUB_REF==='refs/heads/main'&&env.RUNNER_ENVIRONMENT==='github-hosted'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&
  (followup?group==='oct':env.GITHUB_WORKFLOW==='Catalog version study'&&['sep','oct','nov','dec','current'].includes(group)))
const root=join(import.meta.dirname,group)
const read=async path=>JSON.parse(await readFile(path,'utf8'))
const names=Array.from({length:8},(_,i)=>'read_'+(i+1))
const layouts={single:[names],paged:[names.slice(0,4),names.slice(4)],empty:[names.slice(0,4),[],names.slice(4)]}
const versions=(await read(join(root,'package.json'))).dependencies
async function measure(client,layout,filter){
 const pi=client==='pi'
 const pkg=pi?'@earendil-works/pi-coding-agent':'@tencent-ai/codebuddy-code'
 const path=join(root,'node_modules',pkg)
 const version=versions[pkg]
 const pages=layouts[layout],log={pages:[],blocked:0,rounds:[]}
 const report={group,client,version,layout,filter,os:process.platform,arch:process.arch,release:release(),node:process.version,
   started:new Date().toISOString(),stage:'package'}
 const home=await mkdtemp(join(tmpdir(),'version-'))
 const cwd=join(home,'empty')
 const config=join(home,pi?'.pi/agent':'.codebuddy')
 const endpoint=await replay(pages,log)
 const model=await scripted(log)
 const dirs=[dirname(process.execPath)]
 const vars={HOME:home,USERPROFILE:home,TEMP:home,TMP:home,TMPDIR:home,
  PI_CODING_AGENT_DIR:config,PI_OFFLINE:'1',CODEBUDDY_CONFIG_DIR:config,
  DISABLE_AUTOUPDATER:'1',DISABLE_TELEMETRY:'1',CODEBUDDY_CODE_ISOLATE_CUSTOM_MODEL_SUBAGENTS:'1'}
 if(process.platform==='win32'){
   for(const k of ['SYSTEMROOT','WINDIR','COMSPEC','PATHEXT'])if(env[k])vars[k]=env[k]
   vars.APPDATA=vars.LOCALAPPDATA=home
   dirs.push(join(vars.SYSTEMROOT,'System32'))
 }else dirs.push('/usr/bin','/bin')
 vars.PATH=dirs.join(delimiter)
 try{
   const installed=await read(join(path,'package.json'))
   assert.equal(installed.version,version)
   const entry=installed.bin[pi?'pi':'codebuddy']
   assert.ok(/^([.][/])?(bin|dist)[/][a-z0-9/_.-]+$/i.test(entry)&&!entry.includes('..'))
   const cli=async(...args)=>{
     const proc=promisify(execFile)(process.execPath,[join(path,entry),...args],{env:vars,cwd,timeout:45000,killSignal:'SIGKILL',maxBuffer:4*1024*1024})
     proc.child.stdin.end()
     return (await proc).stdout.trim()
   }
   await mkdir(cwd)
   await mkdir(config,{recursive:true})
   report.stage='version'
   assert.equal(await cli('--version'),version)
   report.stage='session'
   const baseUrl=model.url+'/v1',url=endpoint.url+'/mcp'
   const save=(key,value)=>writeFile(join(config,key),JSON.stringify(value),{mode:0o600,flag:'wx'})
   if(pi){
     await save('models.json',{providers:{lab:{baseUrl,api:'openai-completions',apiKey:'local-only',models:[{id:'scripted'}]}}})
     await save('mcp.json',{mcpServers:{lab:{url,exposure:'direct'}}})
     const flags=filter==='auto'?[]:filter==='exact'?['--tools',names.map(n=>'mcp__lab__'+n).join(',')]:['--tools','mcp__lab__*']
     const text=await cli('--provider','lab','--model','scripted','--mode','json','--no-session',...flags,'Read catalog.')
     report.stage='completion'
     assert.equal(JSON.parse(text.split('\n').at(-1)).type,'agent_settled')
   }else{
     await save('models.json',{models:[{id:'scripted',name:'Local script',url:baseUrl+'/chat/completions',apiKey:'local-only',supportsToolCall:true}]})
     const text=await cli('--model','scripted','--output-format','json','--no-session-persistence','--strict-mcp-config',
       '--mcp-config',JSON.stringify({mcpServers:{lab:{type:'http',url}}}),'--tools','WaitForMcpServers,NoDefer(mcp__lab__*)',
       '--permission-mode','dontAsk','--max-turns','1','-p','Read catalog.')
     report.stage='completion'
     assert.equal(JSON.parse(text).at(-1).subtype,'success')
   }
   report.stage='model'
   assert.equal(log.rounds.length,1)
   assert.equal(log.blocked,0)
   report.stage=log.pages.length?'complete':'no-list'
 }catch(err){
   report.error=/Cannot find module 'esbuild'/.test(err.stderr||'')?'ESBUILD':err.killed?'TIMEOUT':err.code==='ERR_ASSERTION'?'CHECK':'EXIT'
 }finally{
   endpoint.close();model.close()
   await rm(home,{recursive:true,force:true,maxRetries:5})
 }
 report.requested=log.pages
 report.blocked=log.blocked
 report.rounds=log.rounds.length
 if(log.rounds.length===1)Object.assign(report,summarize(pages,log.rounds[0]))
 assert.equal(log.blocked,0)
 console.log(JSON.stringify(report))
}
for(const client of ['pi','workbuddy']){
 const choices=client==='pi'&&followup?['pattern','exact','auto']:['pattern']
 for(const filter of choices)for(const layout of Object.keys(layouts))await measure(client,layout,filter)
}
