// Fixed synthetic catalog. The changed descriptions exist only in the model request.
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {program,evaluate} from '../model.mjs'
import {createProvider} from '../../llm_provider/index.mjs'
import {fingerprint} from '../../engine/probe.mjs'
export const load=file=>JSON.parse(readFileSync(new URL(file,import.meta.url),'utf8'))
export function experiment(name,holdout=false){
 const setup=program(load('../example/snapshot.json'),load('../../monitor/example/plan.json'))
 const defs=setup.definitions
 if(name==='history')defs[7].function.description='查询一段时间的铜价走势。给出最近 N 日铜价，按日期升序逐日返回合成市场铜现货价格和单位，N 为 1 至 7。'
 else if(name==='single')defs[0].function.description='只返回一个时点的合成市场铜现货最新报价及单位（元/吨）、日期和来源。多日价格使用历史查询。'
 else if(name!=='base')throw Error('UNKNOWN_VARIANT')
 setup.template.catalogHash=fingerprint([defs,[4,4]])
 const prompts=load(holdout?'./holdout.json':'./prompts.json')
 const sheets=Object.entries(prompts).map(([label,texts])=>{
  const doc=structuredClone(setup.template)
  doc.questions.forEach((q,i)=>q.text=texts[i])
  return [label,doc]
 })
 return {setup,sheets}
}
if(import.meta.main){
 const [variant,out,consent]=process.argv.slice(2)
 if(consent!=='--allow-local-model'||!out)throw Error('node experiment.mjs history|single|base NEW_DIR --allow-local-model')
 const {setup,sheets}=experiment(variant,process.argv[5]==="--holdout")
 mkdirSync(out,{mode:0o700})
 for(const [label,doc] of sheets){
  const provider=createProvider({endpoint:'http://127.0.0.1:9166/v1',model:'qwen-local',maxRequests:3,maxTokens:256,timeoutMs:30000})
  const r=await evaluate(setup,doc,provider)
  writeFileSync(join(out,label+'.json'),JSON.stringify(r,null,2)+'\n',{mode:0o600,flag:'wx'})
  console.log(variant,label,r.passed)
  if(!r.complete)throw Error('Interrupted')
 }
}
