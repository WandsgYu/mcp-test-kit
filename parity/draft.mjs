import {parse,Decimal,ParityError} from './compare.mjs'
// Build a draft from the union of simple scalar paths. Missing fields stay visible.
export function draft(inputs){
  const sources=Object.keys(inputs),leaves=new Map()
  if(sources.length<2)throw new ParityError('INVALID_SOURCES')
  function visit(node,prefix,depth){
    if(node===null){
      if(!prefix)throw new ParityError('MAP_REQUIRED')
      if(!leaves.has(prefix))leaves.set(prefix,null)
      if(leaves.size>100)throw new ParityError('MAP_REQUIRED')
      return
    }
    if(node instanceof Decimal||typeof node!=='object'){
      if(!prefix)throw new ParityError('MAP_REQUIRED')
      if(!leaves.get(prefix))leaves.set(prefix,node instanceof Decimal?'number':typeof node==='boolean'?'boolean':'text')
      if(leaves.size>100)throw new ParityError('MAP_REQUIRED')
    }else if(Object.keys(node).length===0)throw new ParityError('MAP_REQUIRED')
    else for(const [k,v] of Object.entries(node)){
      if(!/^[\p{L}\p{N}_-]+$/u.test(k)||['__proto__','constructor','prototype'].includes(k)||depth>=24)throw new ParityError('MAP_REQUIRED')
      visit(v,prefix?prefix+'.'+k:k,depth+1)
    }
  }
  for(const s of sources)visit(parse(inputs[s]),'',0)
  if(!leaves.size)throw new ParityError('MAP_REQUIRED')
  return JSON.stringify({checks:Array.from(leaves,([path,type])=>({type:type??'text',paths:Object.fromEntries(sources.map(s=>[s,path]))}))},null,2)
}
