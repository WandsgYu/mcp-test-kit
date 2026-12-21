// Standalone offline analysis of parsed JSON. No network, execution or rewriting.
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)
const own=(v,k)=>Object.hasOwn(v,k)
const matches=(v,re)=>typeof v==='string'&&re.test(v)
const id=v=>matches(v,/^[a-zA-Z0-9_.-]{1,128}$/)
const integer=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max
const keys=(v,list)=>object(v)&&Object.keys(v).every(k=>list.includes(k))
const kind=v=>Array.isArray(v)?'array':v===null?'null':typeof v
const types=['integer','number','boolean','object','string','array','null']
const badVerb=/(?:^|[_.-])(delete|remove|send|publish|create|insert|update|write|modify|edit|pay|charge|transfer|purchase|submit|execute|run|drop|destroy|cancel|set|append|upload|post|put|patch|commit|reset|deploy)(?:$|[_.-])/i
function need(ok,code='INVALID_PLAN') {
  if(!ok)throw Object.assign(new Error(code),{code})
}
function checkSize(plan) {
  let count=0,chars=0
  function visit(v,d) {
    need(++count<=100000&&d<=48,'LIMIT')
    if(typeof v==='string')chars+=v.length
    else if(typeof v==='number')need(Number.isFinite(v)&&(!Number.isInteger(v)||Number.isSafeInteger(v)))
    else if(v!==null&&typeof v==='object'){
      for(const k of Object.keys(v)){chars+=k.length;visit(v[k],d+1)}
    } else need(v===null||typeof v==='boolean')
    need(chars<=2097152,'LIMIT')
  }
  visit(plan,0)
}
function checkPlan(p) {
  checkSize(p)
  need(keys(p,['version','endpoint','authorizeReadOnly','allowedTools','timeoutMs','budgetMs','binding','cases'])&&p.version===2&&p.authorizeReadOnly===true)
  const h=['identityHash','namesHash','definitionsHash']
  need(keys(p.binding,['protocol',...h])&&h.every(k=>matches(p.binding[k],/^[a-f0-9]{64}$/))&&
    ['2025-11-25','2025-06-18','2025-03-26','2024-11-05'].includes(p.binding.protocol))
  let url
  try {url=new URL(p.endpoint)}catch{need(false)}
  need(typeof p.endpoint==='string'&&!url.username&&!url.password&&!url.search&&!url.hash&&
    (url.protocol==='https:'||url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)))
  need(integer(p.timeoutMs,50,120000)&&integer(p.budgetMs,p.timeoutMs,1800000))
  checkCases(p)
}
function checkCases(p) {
  need(Array.isArray(p.allowedTools)&&integer(p.allowedTools.length,1,30)&&
    p.allowedTools.every(n=>id(n)&&!badVerb.test(n.replace(/([a-z])([A-Z])/g,'$1_$2')))&&new Set(p.allowedTools).size===p.allowedTools.length)
  need(Array.isArray(p.cases)&&integer(p.cases.length,1,30))
  const ids=new Set()
  for(const c of p.cases) {
    need(keys(c,['id','tool','args','expect','rpcError','toolError'])&&id(c.id)&&!ids.has(c.id)&&object(c.args)&&p.allowedTools.includes(c.tool))
    ids.add(c.id)
    need(['expect','rpcError','toolError'].filter(k=>own(c,k)).length===1)
    if(own(c,'rpcError'))need(Number.isSafeInteger(c.rpcError))
    else if(own(c,'toolError'))need(c.toolError===true)
    else {
      need(Array.isArray(c.expect)&&integer(c.expect.length,1,30))
      for(const r of c.expect) {
        need(keys(r,['path','equals','length','type','contains','min','max'])&&Object.keys(r).length>1)
        need(typeof r.path==='string'&&r.path.length<=256&&r.path.split('.').length<=24&&
          (r.path==='$'||r.path.split('.').every(k=>k==='*'||/^[\p{L}\p{N}_-]+$/u.test(k))))
        if(own(r,'length'))need(integer(r.length,0,1e6))
        if(own(r,'type'))need(types.includes(r.type))
        if(own(r,'contains'))need(typeof r.contains==='string'&&r.contains.length>0)
        for(const k of ['min','max'])if(own(r,k))need(Number.isFinite(r[k]))
        // A reversed interval can be explained directly even before CLI validation.
      }
    }
  }
}

// Private keys for equality comparisons only. Preserve array order and signed zero.
function canonical(v) {
  if(Array.isArray(v))return '['+v.map(canonical).join(',')+']'
  if(object(v))return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}'
  return Object.is(v,-0)?'-0':JSON.stringify(v)
}
function equal(a,b) {
  if(Object.is(a,b))return true
  if(a===null||typeof a!=='object'||kind(a)!==kind(b))return false
  const keys=Object.keys(a)
  return keys.length===Object.keys(b).length&&keys.every(k=>own(b,k)&&equal(a[k],b[k]))
}
function accepts(v,r) {
  return (!own(r,'equals')||equal(v,r.equals))&&
    (!r.type||(r.type==='integer'?Number.isInteger(v):kind(v)===r.type))&&
    (!own(r,'length')||Array.isArray(v)&&v.length===r.length)&&
    (!own(r,'contains')||typeof v==='string'&&v.includes(r.contains))&&
    ((!own(r,'min')&&!own(r,'max'))||Number.isFinite(v)&&!(v<r.min||v>r.max))
}
function visits(v,tail,r) {
  if(!tail.length)return accepts(v,r)
  const [key,...rest]=tail
  if(key==='*')return Array.isArray(v)&&v.length>0&&v.every(x=>visits(x,rest,r))
  return (object(v)||Array.isArray(v))&&own(v,key)&&visits(v[key],rest,r)
}
function domains(r) {
  const out=[]
  if(r.type)out.push(r.type==='integer'?'number':r.type)
  if(own(r,'min')||own(r,'max'))out.push('number')
  if(own(r,'contains'))out.push('string')
  if(own(r,'length'))out.push('array')
  if(own(r,'equals'))out.push(kind(r.equals))
  return out
}
function conflict(rules) {
  if(new Set(rules.flatMap(domains)).size>1)return true
  const fixed=rules.find(r=>own(r,'equals'))
  if(fixed)return rules.some(r=>!accepts(fixed.equals,r))
  const lengths=new Set(rules.filter(r=>own(r,'length')).map(r=>r.length))
  if(lengths.size>1)return true
  const min=Math.max(...rules.map(r=>r.min??-Infinity))
  const max=Math.min(...rules.map(r=>r.max??Infinity))
  return min>max||rules.some(r=>r.type==='integer')&&Math.ceil(min)>Math.floor(max)
}

const index=k=>/^(?:0|[1-9]\d*)$/.test(k)&&Number(k)<4294967295
function descendant(parent,tail,rule) {
  if(own(parent,'equals'))return !visits(parent.equals,tail,rule)
  const [key]=tail
  const domain=domains(parent)[0]
  if(domain==='object')return key==='*'
  if(domain!=='array')return true
  if(key==='*')return parent.length===0
  if(key==='length')return tail.length!==1||(own(parent,'length')?!accepts(parent.length,rule):conflict([rule,{type:'integer',min:0,max:4294967295}]))
  return !index(key)||Number(key)>=parent.length
}
function incompatible(a,b) {
  if(a.r.path===b.r.path)return conflict([a.r,b.r])
  const [left,right]=a.path.length<b.path.length?[a,b]:[b,a]
  for(let i=0;i<left.path.length;i++) {
    const l=left.path[i],r=right.path[i]
    if(l!==r&&!(l==='*'&&index(r))&&!(r==='*'&&index(l)))return false
  }
  if(left.path.length===right.path.length)return conflict([left.r,right.r])
  return descendant(left.r,right.path.slice(left.path.length),right.r)
}
function describe(c,i) {
  const rules=(c.expect??[]).map((r,j)=>({r,n:j+1,key:canonical(r),path:r.path==='$'?[]:r.path.split('.')}))
  const verdict=rules.length?canonical(rules.map(x=>x.key).sort()):c.toolError?'toolError':'rpcError:'+c.rpcError
  return {c,n:i+1,rules,verdict,sample:canonical(c.args)}
}
function checkCase(item,emit) {
  const {n,rules}=item
  const add=(code,rule,otherRule)=>emit(code,n,rule,undefined,otherRule)
  const good=[],paths=new Map()
  for(const b of rules) {
    if(conflict([b.r])){add('IMPOSSIBLE_RULE',b.n);continue}
    const dup=good.find(a=>a.key===b.key)
    if(dup){add('DUPLICATE_RULE',b.n,dup.n);continue}
    const clash=good.find(a=>incompatible(a,b))
    if(clash)add('CONFLICT',b.n,clash.n)
    const group=paths.get(b.r.path)??[]
    if(group.length&&!clash&&!conflict(group.map(x=>x.r))) {
      if(conflict([...group.map(x=>x.r),b.r]))add('GROUP_CONFLICT',b.n)
      else add('REPEATED_PATH',b.n,group[0].n)
    }
    group.push(b)
    paths.set(b.r.path,group)
    good.push(b)
  }
  if(!good.length)return
  const r=good.map(x=>x.r)
  if(r.every(x=>/(^|\.)(?:date|timestamp|source|unit|currency|provider|日期|时间|单位|币种|来源)$/i.test(x.path)))add('CONTEXT_ONLY')
  if(r.some(x=>own(x,'equals')||x.type==='null'||x.length===0))return
  if(r.every(x=>Object.keys(x).every(k=>['path','type'].includes(k))))add('TYPE_ONLY')
  else if(r.every(x=>Object.keys(x).every(k=>['path','type','length'].includes(k))))add('LENGTH_ONLY')
  else if(r.every(x=>Object.keys(x).every(k=>['path','type','contains'].includes(k))))add('SUBSTRING_ONLY')
  else if(r.every(x=>!own(x,'contains')&&!own(x,'length'))&&
    [...paths.values()].every(group=>!group.some(x=>own(x.r,'min'))||!group.some(x=>own(x.r,'max'))))
    add('ONE_SIDED')
}

function checkPair(a,b,emit) {
  if(!a.rules.length||!b.rules.length){emit('SAMPLE_CONFLICT',b.n,undefined,a.n);return true}
  for(const right of b.rules) {
    const left=a.rules.find(x=>incompatible(x,right))
    if(left){emit('SAMPLE_CONFLICT',b.n,right.n,a.n,left.n);return true}
  }
  return false
}
function coverage(group,emit) {
  const add=code=>emit(code,group[0].n)
  const positive=group.filter(x=>x.rules.length)
  if(!positive.length){add('NO_SUCCESS');return}
  if(positive.length===group.length&&group.some(x=>Object.keys(x.c.args).length))add('NO_NEGATIVE')
  const numbers=new Map(),text=new Map(),arrays=new Set(),empty=new Set()
  const paths=new Map()
  function args(v,node) {
    for(const [k,value] of Object.entries(v)) {
      if(!node.has(k))node.set(k,new Map())
      const key=node.get(k)
      if(typeof value==='number') {
        if(!numbers.has(key))numbers.set(key,new Set())
        numbers.get(key).add(value)
      }
      if(typeof value==='string'&&/^(q|query|keyword|search|text|关键词|关键字|搜索词)$/i.test(k))
        text.set(key,text.get(key)||!value.trim())
      if(object(value))args(value,key)
    }
  }
  function exact(v,path) {
    if(path.length>256)return
    if(Array.isArray(v)){
      arrays.add(path)
      if(!v.length)empty.add(path)
    } else if(object(v))for(const [k,child] of Object.entries(v))
      if(/^[\p{L}\p{N}_-]+$/u.test(k))exact(child,path==='$'?k:path+'.'+k)
  }
  for(const entry of group) {
    args(entry.c.args,paths)
    for(const {r,path} of entry.rules) {
      if(own(r,'length')||r.type==='array')arrays.add(r.path)
      if(r.length===0)empty.add(r.path)
      if(own(r,'equals'))exact(r.equals,r.path)
      const i=path.indexOf('*')
      if(i>=0)arrays.add(path.slice(0,i).join('.')||'$')
    }
  }
  if([...numbers.values()].some(values=>values.size===1))add('CHECK_BOUNDARY')
  if([...text.values()].some(hasEmpty=>!hasEmpty))add('CHECK_EMPTY_INPUT')
  if([...arrays].some(path=>!empty.has(path)))add('CHECK_EMPTY_LIST')
}

const proven=new Set(['DUPLICATE_RULE','DUPLICATE_CASE','IMPOSSIBLE_RULE','CONFLICT','GROUP_CONFLICT'])
export function review(plan) {
  checkPlan(plan)
  return analyze(plan)
}
export function reviewCases(cases) {
  checkSize(cases)
  need(Array.isArray(cases)&&integer(cases.length,1,30))
  const draft={cases,allowedTools:[...new Set(cases.map(c=>c?.tool))]}
  checkCases(draft)
  return analyze(draft)
}
function analyze(plan) {
  const groups=new Map(),findings=[]
  function emit(code,caseIndex,rule,otherCase,otherRule) {
    findings.push({kind:proven.has(code)?'PROVEN':'ADVISORY',code,...(caseIndex?{case:caseIndex}:{}),
      ...(rule?{rule}:{}),...(otherCase?{otherCase}:{}),...(otherRule?{otherRule}:{})})
  }
  let assertions=0
  for(const [i,c] of plan.cases.entries()) {
    const item=describe(c,i)
    assertions+=item.rules.length||1
    checkCase(item,emit)
    if(!groups.has(c.tool))groups.set(c.tool,[])
    const group=groups.get(c.tool)
    const sameSample=group.filter(prior=>prior.sample===item.sample)
    const duplicate=sameSample.find(prior=>prior.verdict===item.verdict)
    if(duplicate)emit('DUPLICATE_CASE',item.n,undefined,duplicate.n)
    else if(sameSample.length&&!sameSample.some(prior=>checkPair(prior,item,emit)))
      emit('REPEATED_CALL',item.n,undefined,sameSample[0].n)
    group.push(item)
  }
  for(const group of groups.values())coverage(group,emit)
  if(groups.size<plan.allowedTools.length)emit('UNUSED_ALLOWLIST')
  const count=findings.filter(x=>x.kind==='PROVEN').length
  return {format:'mcp-case-quality/1',summary:{tools:groups.size,cases:plan.cases.length,assertions,
    proven:count,advisories:findings.length-count},findings}
}

const copy={
  IMPOSSIBLE_RULE:['同一条断言无法成立。核对类型、等值、上下限与长度，调整互斥条件。','One assertion cannot hold. Reconcile the type, equality, interval and length predicates.'],
  CONFLICT:['两条断言无法在同一响应中成立。检查父子字段、数组位置、类型和取值，按标准样本修正。','Two assertions cannot hold on one result. Check parent fields, array positions, types and values against the fixture.'],
  GROUP_CONFLICT:['同一路径上的组合条件没有共同取值。合并该路径全部约束，检查区间内是否有整数。','The combined predicates at this path admit no value. Intersect all bounds and check for an integer in that interval.'],
  DUPLICATE_RULE:['一条断言完全重复。保留一条，将另一条用于核对业务值或单位。','The same assertion appears twice. Keep one and use the other to check a value or unit.'],
  DUPLICATE_CASE:['同一工具、入参和判据重复。可换一个样本，或分两轮观察稳定性。','The tool, arguments and assertions repeat. Keep separate runs for stability testing or use a different sample.'],
  REPEATED_PATH:['多个判据检查相同字段。核对是否互补，兼容的类型与范围可合并成一条。','Several checks address one field. Keep complementary checks and combine compatible type and range predicates.'],
  CONTEXT_ONLY:['只检查了单位、日期或来源。再核对一个实际数值或一条记录。','Only context such as unit, date or source is checked. Add a reading or record check if the business result is in scope.'],
  TYPE_ONLY:['只检查类型。用一条已知样本补充等值或可信的上下限。','Only types are checked. Add an exact reference value or justified lower and upper bounds.'],
  LENGTH_ONLY:['长度正确时内容也可能出错。可以再查首条编号、末条日期或每条的单位。','Only structure and length are checked. Verify the first ID, last date or each item’s unit.'],
  SUBSTRING_ONLY:['只检查片段和类型。确认否定句或相似名称不会误通过，优先核对结构化状态值。','Only substrings and types are checked. Test negated phrases and lookalikes. Prefer an exact structured status.'],
  ONE_SIDED:['数值只限定单边。若业务存在另一侧边界，补上对应上下限或使用标准答案。','Only one side of each numeric range is bounded. Add the other bound where justified or compare with a reference value.'],
  SAMPLE_CONFLICT:['同一工具与参数的预期无法由同一结果满足。若数据会变化，固定时间、身份和数据版本再核对。','Identical inputs expect incompatible outcomes for a single result. Pin time, identity and data version before reconciling them.'],
  REPEATED_CALL:['同一工具和参数分多次核对。若只需一份快照，可把判据合入同一用例，减少请求。','The same input is checked in separate calls. Combine assertions if one snapshot suffices to reduce requests.'],
  CHECK_EMPTY_INPUT:['未看到某个查询字段的空白样本。先确认空查询语义，再用受控夹具核对空结果或预期错误。','A query field has no blank sample. Confirm the empty-query contract and check the empty result or expected error in a controlled fixture.'],
  CHECK_EMPTY_LIST:['如果查询可能没有匹配项，补一条预期长度为 0 的用例。','A list has no empty-array check. If no matches are valid, add a zero-length case. Wildcards require a nonempty array.'],
  CHECK_BOUNDARY:['数值参数只试了一个值。可以再试允许的最小值和最大值。','A numeric argument uses only one value. Consult its schema and add checks at the permitted lower and upper limits.'],
  NO_NEGATIVE:['目前只测了成功返回。如果接口约定了错误码，可在测试环境另测一组错误输入。','Only success cases are covered. If the API specifies an error code, try an invalid input in a separate test environment.'],
  NO_SUCCESS:['该工具只有错误路径。增加合法输入，核对一次正常业务结果。','Only error paths are covered. Add a valid input and verify a successful business result.'],
  UNUSED_ALLOWLIST:['允许列表含未使用工具。核对授权范围，移除本轮不需要的工具。','The allowlist includes unused tools. Remove entries outside this run’s scope.']
}
export function advice(code,lang='zh') {
  need(typeof code==='string'&&own(copy,code)&&['zh','en'].includes(lang),'INVALID_ADVICE')
  return copy[code][lang==='en'?1:0]
}

export function markdown(result,lang='zh') {
  need(['zh','en'].includes(lang)&&result?.format==='mcp-case-quality/1'&&
    Array.isArray(result.findings)&&result.findings.length<=5000,'INVALID_REPORT')
  const t=(zh,en)=>lang==='en'?en:zh
  const s=result.summary
  need(['cases','tools','assertions','proven','advisories'].every(k=>integer(s?.[k],0,5000)),'INVALID_REPORT')
  const plural=(n,noun)=>n+' '+noun+(n===1?'':'s')
  const lines=['# '+t('验收计划审查','Acceptance plan review'),'',
    t(s.tools+' 个工具，'+s.cases+' 项用例，'+s.assertions+' 条断言。冲突或重复 '+s.proven+' 项，建议 '+s.advisories+' 项。',
      plural(s.tools,'tool')+', '+plural(s.cases,'case')+' and '+plural(s.assertions,'assertion')+'. '+plural(s.proven,'confirmed finding')+' and '+plural(s.advisories,'suggestion')+'.'),'',
    t('C 表示用例，R 表示该用例内的断言，均从 1 开始。覆盖建议指向同一工具的首个用例。','C identifies the case and R the assertion within it. Both start at 1. Coverage notes point to the first case for the tool.'),'']
  for(const kind of ['PROVEN','ADVISORY']) {
    const selected=result.findings.filter(x=>x?.kind===kind)
    need(selected.length===(kind==='PROVEN'?s.proven:s.advisories),'INVALID_REPORT')
    lines.push('## '+(kind==='PROVEN'?t('约束冲突与重复项','Conflicts and duplicates'):t('复核建议','Review suggestions')),'')
    if(!selected.length)lines.push(t('未触发本组规则。','No matching rules.'))
    for(const f of selected) {
      const text=advice(f.code,lang)
      const position=[]
      for(const [k,label] of [['case','C'],['rule','R'],['otherCase','C'],['otherRule','R']]) {
        if(own(f,k)) {
          need(integer(f[k],1,30),'INVALID_REPORT')
          position.push(label+f[k])
        }
      }
      lines.push('- **'+(position.join(' · ')||t('整份计划','Plan'))+'** · '+f.code+' · '+text)
    }
    lines.push('')
  }
  lines.push(t('仅按本地计划分析。覆盖范围需结合业务契约判断。','Offline plan analysis. Interpret coverage against the business contract.'),'')
  return lines.join('\n')
}
