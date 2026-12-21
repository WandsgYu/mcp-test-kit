import {randomUUID} from 'node:crypto'
import {release} from 'node:os'
import {check,Failure} from '../engine/transport.mjs'
import {fingerprint} from '../engine/probe.mjs'
import {program,approve as questions} from '../selection/model.mjs'
import {createProvider} from '../llm_provider/index.mjs'
import {isolate} from '../raw_client/isolate.mjs'
import {approve,guard} from '../raw_client/guard.mjs'
import {listen,publicText} from '../model_clients/relay.mjs'
import {driver} from './model.mjs'

async function terminal(client,{write,cli},url,baseUrl){
 // Only the local relay sees the actual question. Keep it out of argv.
 const prompt='Answer the approved question using the available MCP tools.'
 if(client==='pi'){
   await write('models.json',{providers:{lab:{baseUrl,api:'openai-completions',apiKey:'local-only',models:[{id:'local-loopback'}]}}})
   await write('mcp.json',{mcpServers:{lab:{url,exposure:'direct'}}})
   const raw=await cli('--provider','lab','--model','local-loopback','--mode','json','--no-session','--tools','mcp__lab__*',prompt)
   const events=raw.split('\n').map(JSON.parse)
   check(events.at(-1)?.type==='agent_settled','CLIENT_COMPLETION')
   const final=events.findLast(x=>x.type==='message_end'&&x.message?.role==='assistant')?.message
   return final?.content.filter(x=>x.type==='text').map(x=>x.text).join('')
 }
 await write('models.json',{models:[{id:'local-loopback',name:'Local model',url:baseUrl+'/chat/completions',apiKey:'local-only',supportsToolCall:true}]})
 const raw=await cli('--model','local-loopback','--output-format','json','--no-session-persistence',
    '--strict-mcp-config','--mcp-config',JSON.stringify({mcpServers:{lab:{type:'http',url}}}),
    '--tools','WaitForMcpServers,NoDefer(mcp__lab__*)','--allowedTools','mcp__lab','--permission-mode','dontAsk','--max-turns','3','-p',prompt)
 const final=JSON.parse(raw).at(-1)
 check(final?.subtype==='success'&&!final.permission_denials?.length,'CLIENT_COMPLETION')
 return final.result
}
function respond(res,delta){
 res.writeHead(200,{'Content-Type':'text/event-stream'})
 const id='chatcmpl-'+randomUUID()
 for(const [i,d] of [{role:'assistant'},delta,{}].entries()){
   const finish_reason=i===2?(delta.tool_calls?'tool_calls':'stop'):null
   const packet={id,object:'chat.completion.chunk',created:1,model:'local-loopback',choices:[{index:0,delta:d,finish_reason}]}
   res.write('data: '+JSON.stringify(packet)+'\n\n')
 }
 res.end('data: [DONE]\n\n')
}
export function prepare(snapshot,plan,document,opts){
 const {client,endpoint,port,model,maxPosts,maxCalls,authorized,local,publicFixtures,merge}=opts
 check(authorized===true&&local===true&&publicFixtures===true,'AUTHORIZATION')
 check(['pi','workbuddy'].includes(client)&&Number.isSafeInteger(port)&&port>=1024&&port<=65535,'OPTIONS')
 check(plan.cases.length<=30&&maxCalls===plan.cases.length&&Number.isSafeInteger(maxPosts)&&maxPosts>=3*maxCalls&&maxPosts<=12000,'QUOTA')
 const planHash=approve(plan,endpoint)
 const setup=program(snapshot,plan)
 check(setup.definitions.every(x=>x.function.name.length<=54),'NAME_LIMIT')
 const prompts=questions(setup,document)
 const provider=createProvider({endpoint:'http://127.0.0.1:'+port+'/v1',model,maxRequests:2*maxCalls,timeoutMs:plan.budgetMs,maxTokens:384})
 const rows=[]
 const report={format:'agent-trial/1',client,planHash,questionsHash:fingerprint(document),time:new Date().toISOString(),
   os:process.platform,arch:process.arch,release:release(),node:process.version,layout:merge?'merged':'original',
   maxCalls,maxPosts,perCaseMs:plan.budgetMs,posts:0,calls:0,rows}
 function budget(method){
   check(report.posts<maxPosts,'POST_LIMIT')
   if(method==='tools/call'){
     check(report.calls<maxCalls,'CALL_LIMIT')
     report.calls++
   }
   report.posts++
 }
 return {report,prompts,chat:provider.chat,budget,usage:provider.stats}
}
async function session(plan,index,client,setup,opts){
 const {prompts,budget,chat}=setup
 const question=prompts[index].text,task=plan.cases[index]
 const row={case:index+1,started:new Date().toISOString(),requests:0,scans:[],attempted:false,visible:null,rounds:[],terminalMatch:false}
 const start=performance.now()
 let mcp,model,gate,state,failure,active=false
 function remaining(){
   check(active&&!failure,'INACTIVE')
   const ms=Math.floor(plan.budgetMs-performance.now()+start)
   check(ms>0,'BUDGET')
   return ms
 }
 function record(e){
   failure??=e instanceof Failure||/^PROVIDER_[A-Z_]{1,48}$/.test(e?.message)?e.message:'SESSION_ERROR'
 }
 const safe=handler=>async(body,res)=>{
   try{remaining();check(state,'STATE');await handler(body,res)}
   catch(e){record(e);if(!res.headersSent)res.writeHead(400);res.end()}
 }
 const route='/'+randomUUID()
 try{
   mcp=await listen(route+'/mcp',safe(async(body,res)=>{
     const value=await state.mcp(body)
     if(body.method==='tools/list')row.pagesRead=(row.pagesRead??0)+1
     if(value===undefined)return res.writeHead(202).end()
     res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({jsonrpc:'2.0',id:body.id,result:value}))
   }))
   model=await listen(route+'/v1/chat/completions',safe(async(body,res)=>respond(res,await state.next(body))))
   active=true
   await isolate(client,[mcp.port,model.port],remaining,async sandbox=>{
     row.version=sandbox.version
     gate=guard(plan,undefined,remaining,row,budget)
     const pages=await gate.open()
     row.sizes=pages.map(p=>p.length)
     const original=pages.flat().map(t=>t.name)
     check(original.every((name,i)=>name===setup.names[i]),'ORDER_CHANGED')
     const offered=opts.merge?[pages.flat()]:pages
     state=driver({client,plan,task,question,row,gate,pages:offered,chat,remaining})
     const answer=await terminal(client,sandbox,mcp.url+route+'/mcp',model.url+route+'/v1')
     check(!mcp.failure&&!model.failure&&state.complete,'CLIENT_COMPLETION')
     if(state.final){
       row.terminalMatch=state.final===publicText(answer)?.trim()
       if(!row.terminalMatch)row.outcome='FINAL_MISMATCH'
       if(opts.answers&&row.terminalMatch)row.answer=state.final
     }
     remaining()
   })
 }catch(e){record(e)}
 finally{
   active=false
   mcp?.dispose()
   model?.dispose()
   if(gate&&await gate.close())row.closeWarning=true
   row.ms=Math.round(performance.now()-start)
 }
 if(failure){row.error=failure;row.outcome='INTERRUPTED'}
 return row
}
export async function evaluate(snapshot,plan,document,opts,save=()=>{}){
 const setup=prepare(snapshot,plan,document,opts)
 setup.names=snapshot.tools.map(x=>x.name)
 const {report}=setup
 for(let i=0;i<plan.cases.length;i++){
   const row=await session(plan,i,opts.client,setup,opts)
   report.rows.push(row)
   save(row)
   if(row.error||row.closeWarning)break
 }
 report.usage=setup.usage()
 report.evidence=report.rows.filter(r=>r.outcome==='EVIDENCE').length
 report.completed=report.rows.length===plan.cases.length&&report.rows.every(r=>!r.error&&!r.closeWarning)
 return report
}
