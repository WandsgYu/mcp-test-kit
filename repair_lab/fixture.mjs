import {createServer} from 'node:http'

export const ledger=[
  ['A',10,'2026-12-17','CU','receipt',10,'kg','posted'],
  ['B',20,'2026-12-18','CU','dispatch',1250,'g','posted'],
  ['C',30,'2026-12-18','CU','receipt',2.125,'kg','posted'],
  ['D',40,'2026-12-16','CU','dispatch',7,'kg','void'],
  ['E',50,'2026-12-20','CU','receipt',9,'kg','planned'],
  ['F',60,'2026-12-19','AL','receipt',5,'kg','posted'],
  ['G',70,'2026-12-20','CU','dispatch',0.375,'kg','posted'],
  ['H',80,'2026-12-18','CU','receipt',250,'g','posted']
].map(([id,seq,date,sku,kind,qty,unit,status])=>({id,seq,date,sku,kind,qty,unit,status}))
const base={sku:{type:'string'},through:{type:'string',description:'Inclusive UTC date, YYYY-MM-DD'}}
function define(name,description,properties){
  return {name,description,annotations:{readOnlyHint:true,destructiveHint:false},
    inputSchema:{type:'object',properties,required:Object.keys(properties),additionalProperties:false}}
}
export const tools=[
  define('get_stock','Posted inventory for a SKU in kg as of an inclusive date.',base),
  define('list_movements','Latest posted movement IDs through a date, newest first with larger seq first for ties.',{...base,limit:{type:'integer',minimum:1,maximum:50}})
]
export const serverInfo={name:'warehouse-repair-fixture',version:'1.0.0'}
export function listen(query,rows=ledger,port=0){
  const server=createServer(async(req,res)=>{
    if(req.url!=='/mcp'||req.method!=='POST'||req.headers.origin)return res.writeHead(403).end()
    let data=''
    for await(const block of req){
      data+=block
      if(data.length>32768)return res.writeHead(413).end()
    }
    try{
      const {id,method,params}=JSON.parse(data)
      if(id===undefined)return res.writeHead(202).end()
      const reply=body=>res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({jsonrpc:'2.0',id,...body}))
      if(method==='initialize')return reply({result:{serverInfo,capabilities:{tools:{}},protocolVersion:'2025-11-25'}})
      if(method==='tools/list')return reply({result:{tools}})
      if(method!=='tools/call')return reply({error:{code:-32601,message:'Method not found'}})
      const args=params.arguments,tool=tools.find(t=>t.name===params.name)
      if(!tool||typeof args?.sku!=='string'||!/^\d{4}-\d\d-\d\d$/.test(args.through)||
         (params.name==='list_movements'&&!(Number.isInteger(args.limit)&&args.limit>=1&&args.limit<=50)))
        return reply({error:{code:-32602,message:'Invalid arguments'}})
      const structuredContent=query(params.name,args,structuredClone(rows))
      return reply({result:{structuredContent,content:[{type:'text',text:JSON.stringify(structuredContent)}]}})
    }catch{return res.writeHead(400).end()}
  })
  return server.listen(port,'127.0.0.1')
}
