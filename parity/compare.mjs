// Browser and Node. No DOM, file access, network, dynamic expressions or raw values in reports.
const channels = ['web','api','mcp']
const object = v => v!==null && typeof v==='object' && !Array.isArray(v)
const keys = (o,allowed) => object(o) && Object.keys(o).every(k=>allowed.includes(k))
const exact = (o,list) => keys(o,list) && list.every(k=>Object.hasOwn(o,k))
export class ParityError extends Error {}
function ensure(ok,code='INVALID_MAPPING') { if (!ok) throw new ParityError(code) }

// Preserve decimal lexemes, reject duplicate keys (including escaped spellings).
export class Decimal {
  constructor(raw) {
    const [base,exp='0']=raw.toLowerCase().split('e')
    ensure(base.length<=48 && Math.abs(+exp)<=100,'NUMBER_LIMIT')
    this.n=BigInt(base.replace('.',''))
    this.e=Number(exp)-(base.split('.')[1]?.length??0)
  }
}
export function parse(text) {
  ensure(typeof text==='string' && text.length<=1024*1024,'INPUT_SIZE')
  let at=0,nodes=0
  const ws=()=>{while(at<text.length&&' \n\r\t'.includes(text[at])) at++}
  function string() {
    const start=at
    ensure(text[at++]==='"','INVALID_JSON')
    while(at<text.length) {
      const ch=text[at++]
      if(ch==='"') return JSON.parse(text.slice(start,at))
      if(ch==='\\') at++
    }
    throw new ParityError('INVALID_JSON')
  }
  const atom=/true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y
  function next(depth) {
    ensure(++nodes<=50000 && depth<=40,'INPUT_LIMIT')
    ws()
    if(text[at]==='"')return string()
    if(text[at]==='['||text[at]==='{') {
      const array=text[at++]==='['
      const out=array?[]:Object.create(null),end=array?']':'}'
      ws()
      if(text[at]!==end)while(true) {
        if(array)out.push(next(depth+1))
        else {
          ws()
          const key=string()
          ensure(!Object.hasOwn(out,key),'DUPLICATE_KEY')
          ws()
          ensure(text[at++]===':','INVALID_JSON')
          out[key]=next(depth+1)
        }
        ws()
        if(text[at]!==',')break
        at++
      }
      ensure(text[at++]===end,'INVALID_JSON')
      return out
    }
    atom.lastIndex=at
    const token=atom.exec(text)?.[0]
    ensure(token,'INVALID_JSON')
    at=atom.lastIndex
    return /^[-0-9]/.test(token)?new Decimal(token):JSON.parse(token)
  }
  try {
    const value=next(0)
    ws()
    ensure(at===text.length,'INVALID_JSON')
    return value
  } catch(e) {
    if(e instanceof ParityError)throw e
    throw new ParityError('INVALID_JSON')
  }
}

const zero=new Decimal('0'),one=new Decimal('1')
const mul=(a,b)=>({n:a.n*b.n,e:a.e+b.e})
const abs=a=>({n:a.n<0n?-a.n:a.n,e:a.e})
function sub(a,b) {
  const e=Math.min(a.e,b.e)
  return {n:a.n*10n**BigInt(a.e-e)-b.n*10n**BigInt(b.e-e),e}
}
function validate(rule,sources) {
  ensure(keys(rule,['type','paths','units','factors','absolute','relative','asOf','maxSkewMs']))
  ensure(['number','text','boolean','timestamp'].includes(rule.type))
  const numeric=rule.type==='number', timed=Object.hasOwn(rule,'asOf')
  ensure(rule.type!=='timestamp'||!timed)
  for(const key of ['absolute','relative'])if(Object.hasOwn(rule,key)) {
    const value=rule[key]
    ensure(numeric && value instanceof Decimal && value.n>=0n && (key!=='relative'||sub(value,one).n<=0n))
  }
  if('units' in rule||'factors' in rule) {
    ensure(numeric && object(rule.factors) && !(rule.factors instanceof Decimal) && 'units' in rule)
    const entries=Object.entries(rule.factors)
    ensure(entries.length>0 && entries.length<=32 && entries.every(([unit,f])=>unit.trim() && unit.length<=64 && f instanceof Decimal && f.n>0n))
    ensure(entries.some(([,f])=>sub(f,one).n===0n))
  }
  if('maxSkewMs' in rule) {
    const m=rule.maxSkewMs
    ensure((timed||rule.type==='timestamp')&&m instanceof Decimal&&m.n>=0n&&m.e>=0&&sub(m,new Decimal('86400000')).n<=0n)
  }
  for(const key of ['paths','units','asOf'])if(key==='paths'||key in rule) {
    ensure(exact(rule[key],sources))
    for(const path of Object.values(rule[key])) {
      ensure(typeof path==='string'&&path.length<=256)
      const parts=path.split('.')
      ensure(parts.length<=24 && parts.every(p=>/^[\p{L}\p{N}_-]+$/u.test(p)&&!['__proto__','prototype','constructor'].includes(p)))
    }
  }
}

export function lookup(value,path) {
  for(const key of path.split('.')) {
    if(value===null||typeof value!=='object'||value instanceof Decimal||!Object.hasOwn(value,key)||
      (Array.isArray(value)&&!/^(0|[1-9]\d*)$/.test(key))) return undefined
    value=value[key]
  }
  return value
}

function timestamp(value) {
  if(typeof value!=='string')return NaN
  const parts=/^(\d{4})-(\d\d)-(\d\d)T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value)
  if(!parts||+parts[1]<1000||+parts[2]<1||+parts[2]>12||+parts[3]<1||
    +parts[3]>new Date(Date.UTC(+parts[1],+parts[2],0)).getUTCDate())return NaN
  return Date.parse(value)
}

export function observe(rule,source,sample) {
  const value=lookup(sample,rule.paths[source])
  if(value===undefined)return {issue:'MISSING'}
  if(value===null)return {issue:'NULL_VALUE'}
  let time
  if(rule.asOf||rule.type==='timestamp') {
    const t=rule.asOf?lookup(sample,rule.asOf[source]):value
    if(t===undefined)return {issue:'MISSING_TIME'}
    time=timestamp(t)
    if(!Number.isFinite(time))return {issue:'INVALID_TIME'}
  }
  if(rule.type==='number') {
    if(!(value instanceof Decimal))return {issue:'TYPE'}
    const unit=rule.units?lookup(sample,rule.units[source]):undefined
    if(rule.units&&unit===undefined)return {issue:'MISSING_UNIT'}
    if(rule.units&&(typeof unit!=='string'||!Object.hasOwn(rule.factors,unit)))return {issue:'UNKNOWN_UNIT'}
    return {time,value:mul(value,rule.units?rule.factors[unit]:one),unit}
  }
  if(rule.type!=='timestamp'&&typeof value!==(rule.type==='text'?'string':'boolean'))return {issue:'TYPE'}
  return {time,value}
}

function pair(rule,left,right,a,b) {
  const p={left,right}
  if(a.issue||b.issue)return {...p,status:'INCOMPLETE'}
  const skew=rule.maxSkewMs?Number(rule.maxSkewMs.n)*10**rule.maxSkewMs.e:0
  if(a.time!==undefined&&Math.abs(a.time-b.time)>skew)return {...p,status:'TIME_GAP'}
  if(rule.type==='timestamp')return {...p,status:'MATCH'}
  if(rule.type!=='number')return {...p,status:a.value===b.value?'MATCH':'DIFFERENT'}
  const delta=sub(b.value,a.value)
  const ok=sub(abs(delta),rule.absolute??zero).n<=0n||
    sub(abs(delta),mul(abs(a.value),rule.relative??zero)).n<=0n
  return {...p,status:ok?'MATCH':'DIFFERENT',converted:a.unit!==b.unit,
    direction:delta.n===0n?'SAME':delta.n>0n?'HIGHER':'LOWER'}
}

function evaluate(rule,index,sources,samples) {
  validate(rule,sources)
  const observations=sources.map(s=>observe(rule,s,samples[s]))
  const issues=observations.flatMap((o,i)=>o.issue?[{source:sources[i],code:o.issue}]:[])
  const pairs=[]
  for(let i=0;i<sources.length;i++)for(let j=i+1;j<sources.length;j++)
    pairs.push(pair(rule,sources[i],sources[j],observations[i],observations[j]))
  const conflict=sources.length===3&&pairs[0].status==='DIFFERENT'
  const differs=pairs.filter(p=>p.status==='DIFFERENT').length
  const status=conflict?'BASELINE_CONFLICT':issues.length?'INCOMPLETE':
    pairs.some(p=>p.status==='TIME_GAP')?'TIME_GAP':!differs?'MATCH':
    sources.length===2?'DIFFERENT':differs===2?'MCP_DEVIATION':'BORDERLINE'
  return {index:index+1,type:rule.type,status,issues,pairs}
}

export function compare(mappingJson,inputs) {
  const mapping=parse(mappingJson)
  ensure(exact(mapping,['checks'])&&Array.isArray(mapping.checks)&&mapping.checks.length>0&&mapping.checks.length<=100)
  ensure(keys(inputs,channels)&&Object.keys(inputs).length>=2,'INVALID_SOURCES')
  const sources=channels.filter(s=>Object.hasOwn(inputs,s))
  const samples=Object.fromEntries(sources.map(s=>[s,parse(inputs[s])]))
  const rows=mapping.checks.map((rule,i)=>evaluate(rule,i,sources,samples))
  const counts={}
  for(const row of rows)counts[row.status]=(counts[row.status]??0)+1
  return {format:'mcp-parity/1',sources,rows,counts,passed:counts.MATCH??0,total:rows.length}
}

export const labels={
  web:['网站','Web'],api:['API','API'],mcp:['MCP','MCP'],
  MATCH:['一致','Match'],INCOMPLETE:['资料不完整','Incomplete'],TIME_GAP:['时点不一致','Time gap'],
  BASELINE_CONFLICT:['网站与 API 冲突','Web/API conflict'],DIFFERENT:['两方值不同','Values differ'],
  MCP_DEVIATION:['MCP 与两方偏离','MCP differs from both'],BORDERLINE:['容差边界','Tolerance boundary'],
  HIGHER:['偏高','higher'],LOWER:['偏低','lower'],SAME:['相等','equal'],
  MISSING:['字段缺失','missing field'],NULL_VALUE:['空值','null'],
  TYPE:['类型不符','wrong type'],MISSING_UNIT:['单位缺失','missing unit'],UNKNOWN_UNIT:['单位未映射','unknown unit'],
  INVALID_TIME:['时间格式无效','invalid time'],MISSING_TIME:['时间缺失','missing time']
}
export const advice={
  BASELINE_CONFLICT:['先核对网站和 API 的来源、权限与统计范围，再复核 MCP。','Resolve the web/API source, permission or scope discrepancy first.'],
  TIME_GAP:['对齐时区、数据批次与缓存更新时间，再比数值。','Align time zones, snapshots and cache refresh times.'],
  INCOMPLETE:['先核对字段映射、类型和单位定义，补齐样本再测。','Check paths, types and units. Re-export incomplete data.'],
  MCP_DEVIATION:['核对 MCP 的取数条件、单位换算和结果序列化，再用同批样本复测。','Check MCP filters, conversion and serialization. Retest the same snapshot.'],
  BORDERLINE:['只有一组配对超差。核对舍入精度和相对容差的基数。','One pair is outside tolerance. Review rounding and reference values.'],
  DIFFERENT:['核对双方使用的数据版本与转换规则，补充独立基准。','Check both versions and conversions against an independent reference.']
}
export function markdown(report,language='zh') {
  const en=language==='en',n=en?1:0
  const label=key=>labels[key]?.[n]
  const lines=[en?'# Offline parity check':'# 离线业务一致性核对','',
    report.sources.map(label).join(' / ')+' · '+(en?'Matched ':'一致 ')+report.passed+'/'+report.total,'',
    en?'| # | Result | Pair checks | Issues |':'| 序号 | 结论 | 配对检查 | 异常 |','|---:|---|---|---|']
  const fixes=[]
  for(const r of report.rows) {
    const pairs=r.pairs.map(p=>label(p.left)+' → '+label(p.right)+' '+label(p.status)+
      (p.direction&&p.status==='DIFFERENT'?' ('+label(p.direction)+')':'')+(p.converted?(en?' [converted]':' [已换算]'):''))
    lines.push('| '+[r.index,label(r.status),pairs.join(' · '),r.issues.map(e=>label(e.source)+' '+label(e.code)).join(' · ')||'—'].join(' | ')+' |')
    if(advice[r.status])fixes.push('- '+r.index+'　'+advice[r.status][n])
  }
  if(fixes.length)lines.push('',en?'## Next checks':'## 修复与复测','',...fixes)
  lines.push('',en?'Numbers refer to mapping order. Arrows compare the right value to the left. Offline files only.':
    '序号对应映射顺序。偏高、偏低指箭头右侧相对左侧。仅比较导入文件。','')
  return lines.join('\n')
}
