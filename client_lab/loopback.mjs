import { createServer } from 'node:http'
import { once } from 'node:events'

export const host = '127.0.0.1'
export const prefix = 'mcp__lab__'
export async function read(stream) {
  let total=0
  const chunks=[]
  for await (const chunk of stream) {
    if ((total+=chunk.length)>1048576) throw Error('response-too-large')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString())
}
export async function local(handler) {
  const server = createServer(async (req,res)=>{
    try {
      if (req.method!=='POST'||req.headers.origin||req.headers.host!==host+':'+server.address().port)
        return res.writeHead(405).end()
      await handler(req.url,await read(req),res)
    } catch {
      res.writeHead(400).end()
    }
  })
  server.listen(0,host)
  await once(server,'listening')
  return {
    url:'http://'+host+':'+server.address().port,
    close(){ server.closeAllConnections(); server.close() }
  }
}

export async function replay(pages,log) {
  return local((path,{id,method,params},res)=>{
    if (path!=='/mcp') return res.writeHead(404).end()
    const send=result=>res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({jsonrpc:'2.0',id,result}))
    if (method==='initialize') return send({protocolVersion:'2025-11-25',serverInfo:{name:'replay',version:'1'},capabilities:{tools:{}}})
    if (method==='notifications/initialized') return res.writeHead(202).end()
    if (method==='tools/list') {
      const index=params?.cursor===undefined ? 0 : pages.findIndex((_,i)=>i>0 && params.cursor==='next-'+i)
      if (index<0) return res.writeHead(400).end()
      log.pages.push(index+1)
      return send({
        tools:pages[index].map(name=>({name,description:'Read synthetic data.',inputSchema:{type:'object',properties:{}}})),
        nextCursor:index+1<pages.length ? 'next-'+(index+1) : undefined
      })
    }
    if (method==='tools/call') log.blocked++
    res.writeHead(403).end()
  })
}

export function summarize(pages,declared) {
  const visible = new Set(declared)
  const names = pages.flat()
  const exposure=pages.map((page,i)=>({
    page:i+1,count:page.length,visible:page.filter(name=>visible.has(prefix+name)).length,
    missingPositions:page.flatMap((name,j)=>visible.has(prefix+name)?[]:[j+1])
  }))
  const matched=exposure.reduce((n,p)=>n+p.visible,0)
  return {total:names.length,matched,unmatchedDeclarations:declared.length-matched,exposure}
}

export async function scripted(log) {
  return local((path,{tools=[]},res)=>{
    if (path!=='/v1/chat/completions') return res.writeHead(404).end()
    const declared=tools.map(t=>t.function?.name).filter(n=>n?.startsWith(prefix))
    log.rounds.push(declared)
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    for (const delta of [{role:'assistant'},{content:'Done'},{}]) {
      const choices=[{index:0,delta,finish_reason:Object.keys(delta).length?null:'stop'}]
      res.write('data: '+JSON.stringify({id:'chatcmpl-lab',created:1,model:'scripted',object:'chat.completion.chunk',choices})+'\n\n')
    }
    res.end('data: [DONE]\n\n')
  })
}
