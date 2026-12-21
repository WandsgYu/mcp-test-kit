import {createServer} from 'node:http'
import {once} from 'node:events'

// Independent of the expected answers. All shipments are fictional.
const shipments={
 A7:{mass:1260,volume:1800,paid:18,fee:25,hops:['湖港','山城','海湾']},
 B2:{mass:800,volume:200,paid:12,fee:12,hops:['青湖','云站']}
}
const parcel={parcel:{type:'string',enum:['A7','B2']}}
const table=[
 ['get_weight','查询包裹重量','取件员用秤称出的实际净重，单位克。计费重请另用 get_billable。',parcel,r=>({grams:r.mass})],
 ['get_billable','查询包裹重量','运费结算使用的计费重量，单位克。取实重和体积重中的较大值。',parcel,r=>({grams:Math.max(r.mass,r.volume)})],
 ['get_amount','查询运费金额','已缴的运费金额，单位元，排除未付部分。',parcel,r=>({yuan:r.paid})],
 ['get_balance','查询运费金额','尚需补交的运费差额，单位元。已结清则返回零。',parcel,r=>({yuan:r.fee-r.paid})],
 ['get_route','查询包裹路线','按先后顺序列出经过的站点。skip 是要跳过的站数，列出全部时填零。',{...parcel,skip:{type:'integer',minimum:0,maximum:4}},(r,a)=>({stops:r.hops.slice(a.skip)})],
 ['get_days','查询运输时间','按目的地区查预计运输天数。东区使用 east，北区使用 north。',{region:{type:'string',enum:['east','north']}},(_,a)=>({days:a.region==='east'?2:4})]
]
export const explicit=name=>({
 get_amount:'get_shipping_fee_paid_yuan',get_balance:'get_shipping_fee_still_due_yuan'
})[name]??name
export function tools(revised,named=false,source=shipments){
 return table.map(([name,short,description,properties])=>({
   name:named?explicit(name):name,description:revised?description:short,
   inputSchema:{type:'object',properties:properties.parcel?{...properties,parcel:{type:'string',enum:Object.keys(source)}}:properties,required:Object.keys(properties),additionalProperties:false},
   annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false}
 }))
}
export async function serve(named=false,source=shipments){
 let revised=false
 const calls=[]
 const api=createServer(async(req,res)=>{
   if(req.method!=='POST'||req.url!=='/mcp'||req.headers.origin)return res.writeHead(405).end()
   try{
     let text=''
     for await(const chunk of req){text+=chunk;if(text.length>16384)throw Error()}
     const {jsonrpc,id,method,params={}}=JSON.parse(text)
     if(jsonrpc!=='2.0')throw Error()
     if(id===undefined)return res.writeHead(202).end()
     const send=body=>res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({jsonrpc,id,...body}))
     if(method==='initialize')return send({result:{protocolVersion:'2025-11-25',serverInfo:{name:'parcel-demo',version:'1.0.0'},capabilities:{tools:{}}}})
     if(method==='tools/list')return send({result:{tools:tools(revised,named,source)}})
     if(method!=='tools/call')return send({error:{code:-32601,message:'Unknown method'}})
     const entry=table.find(x=>(named?explicit(x[0]):x[0])===params.name),args=params.arguments
     if(!entry||!args||Object.keys(args).length!==Object.keys(entry[3]).length||
       Object.entries(entry[3]).some(([k,s])=>s.enum?!(k==='parcel'?Object.keys(source):s.enum).includes(args[k]):!Number.isInteger(args[k])||args[k]<s.minimum||args[k]>s.maximum))
       return send({error:{code:-32602,message:'Invalid arguments'}})
     const value=entry[4](source[args.parcel],args)
     calls.push({tool:params.name,args,value})
     send({result:{content:[{type:'text',text:JSON.stringify(value)}],structuredContent:value}})
   }catch{res.writeHead(400).end()}
 })
 api.listen(0,'127.0.0.1')
 await once(api,'listening')
 return {url:'http://127.0.0.1:'+api.address().port+'/mcp',calls,revise(){revised=true},close(){api.closeAllConnections();api.close()}}
}
