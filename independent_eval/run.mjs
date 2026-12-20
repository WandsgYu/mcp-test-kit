import {mkdir,writeFile} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {audit} from './sdk.mjs'
import {verify,equivalent} from './verify.mjs'

const directory=new URL('./runs/'+randomUUID()+'/',import.meta.url)
await mkdir(directory,{mode:0o700,recursive:true})
console.log('Local evidence',directory.pathname.split('/').at(-2))
let first
for(let i=1;i<=3;i++){
  const result=await audit()
  await writeFile(new URL('round-'+i+'.json',directory),JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600})
  verify(result)
  first??=result
  if(!equivalent(first,result)) throw Error('Round differed from first run. Inspect saved evidence.')
  console.log('Round',i,'·',result.runs.reduce((n,r)=>n+r.calls.length,0),'tool calls ·',result.previousHandshakes.length,'previous-version handshakes · observed behavior reproduced')
}
