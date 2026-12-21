import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {listen} from '../model_clients/relay.mjs'

export const cases={
  baseline:[860,860],
  staleText:[950,860],
  staleObject:[860,950],
  staleBoth:[950,950],
  restored:[860,860]
}
export const task={tool:'get_inventory',args:{},expect:[{path:'value',equals:860}]}
export const tool={
  name:task.tool,description:'Return synthetic inventory in tonnes.',
  annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false},
  inputSchema:{type:'object',properties:{},additionalProperties:false},
  outputSchema:{type:'object',properties:{value:{type:'integer'},unit:{type:'string'}},required:['value','unit'],additionalProperties:false}
}
export function result(mode){
  const [text,object]=cases[mode]
  return {content:[{type:'text',text:JSON.stringify({value:text,unit:'t'})}],structuredContent:{value:object,unit:'t'}}
}
export function values(reply){
  assert.ok(!reply.isError)
  const parts=reply.content?.filter(x=>x.type==='text')??[]
  assert.ok(parts.length<=1)
  function extract(value){
    if(value==null)return null
    assert.ok([860,950].includes(value.value)&&value.unit==='t')
    return value.value
  }
  const text=parts.length?extract(JSON.parse(parts[0].text)):null
  const structured=extract(reply.structuredContent)
  assert.ok(text!==null||structured!==null)
  return {text,structured}
}
export async function service(mode,controller){
  const path='/'+randomUUID()+'/mcp',trace=[]
  const api=await listen(path,async(body,res)=>{
    const {method,id,params}=body
    assert.equal(body.jsonrpc,'2.0')
    assert.ok(trace.length<30)
    if(method==='server/discover'){
      trace.push(method)
      res.writeHead(200,{'Content-Type':'application/json'})
      return res.end(JSON.stringify({jsonrpc:'2.0',id,error:{code:-32601,message:'Method not found'}}))
    }
    assert.ok(['initialize','notifications/initialized','tools/list','tools/call','ping','resources/list','resources/templates/list','prompts/list'].includes(method))
    if(method==='tools/call'){
      assert.equal(params.name,task.tool)
      assert.deepEqual(params.arguments??{},task.args)
      assert.ok(trace.includes('tools/list')&&!trace.includes(method))
    }
    trace.push(method)
    let value
    if(controller){
      value=await controller.mcp(body)
    }else{
      switch(method){
        case 'initialize':value={protocolVersion:'2025-11-25',capabilities:{tools:{}},serverInfo:{name:'stock',version:'1.0.0'}};break
        case 'notifications/initialized':break
        case 'tools/list':value={tools:[tool]};break
        case 'tools/call':value=result(mode);break
        case 'resources/list':value={resources:[]};break
        case 'resources/templates/list':value={resourceTemplates:[]};break
        case 'prompts/list':value={prompts:[]};break
        case 'ping':value={}
      }
    }
    if(value===undefined)return res.writeHead(202).end()
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({jsonrpc:'2.0',id,result:value}))
  })
  return {api,trace,url:api.url+path}
}
