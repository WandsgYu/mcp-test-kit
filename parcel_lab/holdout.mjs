// A new synthetic batch, with the fee tool names fixed before the run.
export const batch={
 R3:{mass:2340,volume:3100,paid:29,fee:44,hops:['松桥','南岭','河口']},
 K8:{mass:750,volume:250,paid:23,fee:23,hops:['花城','西滩']}
}
export const cases=[
 ['取件时，包裹 R3 称出来多少克？','get_weight',{parcel:'R3'},'grams',2340],
 ['R3 这单的计费重量是多少克？','get_billable',{parcel:'R3'},'grams',3100],
 ['请查一下包裹 R3 已经付掉的邮费。','get_amount',{parcel:'R3'},'yuan',29],
 ['帮我看看 R3 还有多少元运费没交。','get_balance',{parcel:'R3'},'yuan',15],
 ['K8 这单寄件费还欠多少元？','get_balance',{parcel:'K8'},'yuan',0],
 ['K8 的运费已支付多少？','get_amount',{parcel:'K8'},'yuan',23],
 ['不含第一站，R3 后面走过的站点按时间怎么排？','get_route',{parcel:'R3',skip:1},'stops',['南岭','河口']],
 ['把 K8 的途经站按顺序都告诉我。','get_route',{parcel:'K8',skip:0},'stops',['花城','西滩']],
 ['目的地选东区的话，运输预计多少天？','get_days',{region:'east'},'days',2],
 ['发包裹去北区，一般几天能送到？','get_days',{region:'north'},'days',4]
]
export function rubric(base,hash){
 const rules=structuredClone(base.rules)
 for(const [i,value] of [2340,3100,29,15,0,23].entries())rules[i].quantities[0].value=String(value)
 for(const [i,places] of [[6,['南岭','河口']],[7,['花城','西滩']]]){
   rules[i].order=places.map(value=>[value])
   rules[i].counts[0].terms=places
 }
 return {format:base.format,basis:'independent',questionsHashes:[hash],rules}
}
