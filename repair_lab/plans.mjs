import {bindCatalog} from '../universal/binding.mjs'
import {fingerprint} from '../engine/probe.mjs'
import {tools,serverInfo} from './fixture.mjs'
const date=day=>'2026-12-'+day
function stock(id,sku,day,value){
  return {id,tool:'get_stock',args:{sku,through:date(day)},expect:[
    {path:'value',type:'number',equals:value},{path:'unit',equals:'kg'},{path:'sku',equals:sku}]}
}
function history(id,sku,day,limit,ids){
  return {id,tool:'list_movements',args:{sku,through:date(day),limit},expect:[{path:'ids',equals:ids,length:ids.length}]}
}
export const suite=[
  stock('stock-before','CU',16,0),
  stock('stock-end','CU',20,10.75),
  stock('stock-day','CU',18,11.125),
  stock('stock-inactive','ZN',20,0),
  history('recent','CU',20,3,['G','H','C']),
  history('ties','CU',18,2,['H','C']),
  history('other-sku','AL',20,3,['F']),
  history('no-rows','ZN',20,4,[]),
  {id:'bad-limit',tool:'list_movements',args:{sku:'CU',through:date(20),limit:0},rpcError:-32602}
]
export function plan(endpoint,cases=suite){
  return {version:2,authorizeReadOnly:true,endpoint,timeoutMs:4000,budgetMs:30000,
    allowedTools:tools.map(t=>t.name),
    binding:bindCatalog('2025-11-25',serverInfo,tools.map(t=>[t.name,fingerprint(t)])),cases}
}
