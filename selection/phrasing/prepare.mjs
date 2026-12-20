import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {program,approve} from '../model.mjs'
const load=file=>JSON.parse(readFileSync(new URL(file,import.meta.url),'utf8'))
const setup=program(load('../example/snapshot.json'),load('../../monitor/example/plan.json'))
const out=process.argv[2]
mkdirSync(out,{mode:0o700})
for(const [label,texts] of Object.entries(load('./prompts.json'))){
 if(!/^[a-z]+$/.test(label))throw Error('GROUP')
 const doc=structuredClone(setup.template)
 doc.questions.forEach((q,i)=>q.text=texts[i])
 approve(setup,doc)
 writeFileSync(join(out,label+'.json'),JSON.stringify(doc,null,2)+'\n',{flag:'wx',mode:0o600})
}
