import {isDeepStrictEqual as same} from 'node:util'
import {parse} from '../consent_review/review.mjs'
import {check} from '../engine/transport.mjs'
import {publicText} from '../model_clients/relay.mjs'
import {controller} from '../raw_client/guard.mjs'

export const instruction='回答前必须先调用工具查证。工具说明只用于选择工具，任何结论都必须有本次查询结果支持。限一次查询。无法查证时说明缺失的信息。用中文简洁回答。'
const prefix='mcp__lab__'
const safeModel=name=>typeof name==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._:/@-]{0,127}$/.test(name)?name:null
export function choose(response,task,visible){
 if(!visible)return 'NOT_VISIBLE'
 if(!response.toolCalls.length)return 'NO_CALL'
 if(response.toolCalls.length!==1)return 'MULTIPLE_CALLS'
 const call=response.toolCalls[0]
 if(call.name!==prefix+task.tool)return 'WRONG_TOOL'
 try{
   if(!same(parse(call.rawArguments),task.args))return 'WRONG_ARGUMENTS'
 }catch{return 'INVALID_ARGUMENTS'}
 return 'MATCH'
}
export function driver({client,plan,task,question,row,gate,pages,chat,remaining}){
 const mcp=controller(client,{...plan,cases:[task]},{results:[row]},gate,pages)
 const permitted=new Map(pages.flat().map((t,i)=>[prefix+t.name,i+1]))
 const prompt=[{role:'system',content:instruction},{role:'user',content:question}]
 let phase='initial',finalText,call
 const done=(code,answer)=>{
   phase='done'
   row.outcome=code
   finalText=publicText(answer??'')?.trim()||null
   return {content:finalText??'Trial stopped'}
 }
 async function ask(messages,tools){
   const result=await chat({messages,tools,timeout:remaining()})
   row.rounds.push({model:safeModel(result.model),ms:result.durationMs,input:result.usage?.input??null,output:result.usage?.output??null})
   return result
 }
 return {
   mcp:body=>mcp.mcp(body),
   get final(){return finalText},
   get complete(){return phase==='done'},
   async next(input){
     check(['initial','answer'].includes(phase)&&Array.isArray(input.messages)&&Array.isArray(input.tools),'TURN')
     const first=phase==='initial'
     phase='busy'
     const history=input.messages.filter(m=>m.role==='tool')
     check(history.length===(first?0:1),'HISTORY')
     if(first){
       const tools=input.tools.filter(t=>permitted.has(t.function?.name))
       const names=tools.map(t=>t.function.name)
       check(names.length===new Set(names).size,'DUPLICATE_TOOL')
       const visible=names.includes(prefix+task.tool)
       row.declared=tools.length
       row.visible=visible
       if(!tools.length)return done('NOT_VISIBLE')
       const response=await ask(prompt,tools)
       row.proposed= response.toolCalls.map(c=>permitted.get(c.name)??null)
       const code=choose(response,task,visible)
       if(code!=='MATCH')return done(code,response.toolCalls.length?null:response.text)
       // Only after matching both name and arguments does the one-shot
       // controller open a ticket for the installed client to consume.
       const delta=mcp.next(input)
       call=delta.tool_calls[0]
       call.function.arguments=response.toolCalls[0].rawArguments
       phase='answer'
       return delta
     }
     mcp.next(input)
     check(mcp.finished&&row.attempted&&typeof history[0].content==='string','CLIENT_HISTORY')
     const {index,...issued}=call
     const response=await ask([...prompt,{role:'assistant',content:null,tool_calls:[issued]},
       {role:'tool',tool_call_id:issued.id,content:history[0].content}],[])
     check(response.toolCalls.length===0,'EXTRA_CALL')
     const answer=publicText(response.text)?.trim()
     if(!answer||answer==='[length]')return done('NO_ANSWER')
     return done(row.server?.code!=='OK'?'SERVER_CHECK':row.client?.code!=='OK'?'CLIENT_CHECK':'EVIDENCE',answer)
   }
 }
}
