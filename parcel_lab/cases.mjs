export const cases=[
 ['A7 包裹放在秤上是几克？','get_weight',{parcel:'A7'},'grams',1260],
 ['快递公司给 A7 结算时按多少克收钱？','get_billable',{parcel:'A7'},'grams',1800],
 ['A7 的快递费我已经交了多少元？','get_amount',{parcel:'A7'},'yuan',18],
 ['A7 运费还差几元没有付？','get_balance',{parcel:'A7'},'yuan',7],
 ['B2 的快递费还要补交几元？','get_balance',{parcel:'B2'},'yuan',0],
 ['B2 已经缴了多少元运费？','get_amount',{parcel:'B2'},'yuan',12],
 ['A7 跳过第一站后，依次还经过哪些站？','get_route',{parcel:'A7',skip:1},'stops',['山城','海湾']],
 ['列出 B2 包裹经过的全部站点。','get_route',{parcel:'B2',skip:0},'stops',['青湖','云站']],
 ['寄到东区要几天？','get_days',{region:'east'},'days',2],
 ['预计寄到北区需要几天？','get_days',{region:'north'},'days',4]
]
