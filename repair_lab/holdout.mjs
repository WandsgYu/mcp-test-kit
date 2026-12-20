// Independent rows and expected values. Do not include in the repair request.
const posted=(seq,day,kind,qty,unit,status='posted',sku='SN')=>({
  seq,id:'M'+seq,date:'2026-12-'+day,sku,kind,qty,unit,status
})
export const hiddenRows=[
  posted(7,22,'receipt',11.111,'kg'),
  posted(2,21,'dispatch',33,'g'),
  posted(5,21,'receipt',0.1,'kg'),
  posted(4,21,'dispatch',500,'g','planned'),
  posted(3,20,'receipt',0.2,'kg'),
  posted(6,20,'dispatch',700,'g','void'),
  posted(1,19,'dispatch',1,'g'),
  posted(8,21,'dispatch',3999,'g','posted','FE'),
  posted(9,22,'receipt',108,'g')
]
const snapshots=[
  [18,0,[]],
  [19,-0.001,['M1']],
  [20,0.199,['M3','M1']],
  [21,0.266,['M5','M2','M3','M1']],
  [22,11.485,['M9','M7','M5','M2','M3','M1']]
]
export const hiddenCases=snapshots.flatMap(([day,value,ids])=>{
  const args={sku:'SN',through:'2026-12-'+day}
  return [
    {id:'balance-'+day,tool:'get_stock',args,expect:[{path:'value',type:'number',equals:value},{path:'unit',equals:'kg'}]},
    ...[1,3,20].map(limit=>({id:'rows-'+day+'-'+limit,tool:'list_movements',args:{...args,limit},expect:[{path:'ids',equals:ids.slice(0,limit)}]}))
  ]
})
