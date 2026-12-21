import {profile} from '../raw_client/isolate.mjs'
import {mkdtemp,cp,rm,mkdir,writeFile} from 'node:fs/promises'
import {join,dirname,delimiter} from 'node:path'
import {tmpdir} from 'node:os'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import assert from 'node:assert/strict'
const exec=promisify(execFile)
export async function sandbox(ports,fn){
 const hosted=process.env.GITHUB_ACTIONS==='true'
 if(hosted)assert.ok(process.env.GITHUB_REPOSITORY==='WandsgYu/mcp-test-kit'&&process.env.GITHUB_WORKFLOW==='Qwen Code study'&&
    process.env.GITHUB_EVENT_NAME==='workflow_dispatch'&&process.env.GITHUB_REF==='refs/heads/main'&&process.env.RUNNER_ENVIRONMENT==='github-hosted')
 else assert.ok(process.platform==='darwin'&&!process.execPath.startsWith('/Users/'))
 const home=await mkdtemp(join(hosted?tmpdir():'/private/tmp','qwen-test-'))
 try{
   const cwd=join(home,'empty'),config=join(home,'.qwen')
   await mkdir(cwd);await mkdir(config)
   const source=join(import.meta.dirname,'node_modules/@qwen-code/qwen-code')
   const code=hosted?source:join(home,'client')
   if(!hosted)await cp(source,code,{recursive:true})
   const env={HOME:home,TMP:home,TEMP:home,TMPDIR:home,USERPROFILE:home,NO_COLOR:'1',CI:'true',
    DISABLE_AUTOUPDATER:'1',QWEN_DISABLE_UPDATE_CHECK:'1',LANG:'en_US.UTF-8'}
   const dirs=[dirname(process.execPath)]
   if(process.platform==='win32'){
     for(const key of ['SYSTEMROOT','WINDIR','COMSPEC','PATHEXT'])if(process.env[key])env[key]=process.env[key]
     dirs.push(join(env.SYSTEMROOT,'System32'));env.APPDATA=env.LOCALAPPDATA=home
   }else dirs.push('/usr/bin','/bin')
   env.PATH=dirs.join(delimiter)
   async function cli(...args){
     const command=[process.execPath,join(code,'cli-entry.js'),...args]
     if(!hosted)command.unshift('/usr/bin/sandbox-exec','-p',profile(home,ports))
     const processRun=exec(command[0],command.slice(1),{env,cwd,maxBuffer:4*1024*1024,timeout:45000,killSignal:'SIGKILL'})
     processRun.child.stdin.on('error',()=>{})
     processRun.child.stdin.end()
     return (await processRun).stdout.trim()
   }
   const settings=value=>writeFile(join(config,'settings.json'),JSON.stringify(value),{mode:0o600,flag:'wx'})
   return await fn({cli,settings,env})
 }finally{await rm(home,{recursive:true,force:true,maxRetries:5})}
}
