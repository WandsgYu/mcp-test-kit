// Browser and Node ESM. Reuse the existing MCP channel shape and ambiguity checks.
import {checkChannels} from '../channels/check.mjs'

const missing=Symbol('missing')
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)
const kind=x=>x===missing?'absent':x===null?'null':Array.isArray(x)?'array':typeof x
const own=(x,k)=>Object.hasOwn(x,k)
const units=/(?:^|[_-])(?:units?|currency|currency_?code|uom)$|(?:单位|币种)$/i
const unitField=k=>units.test(k.replace(/([a-z0-9])([A-Z])/g,'$1_$2'))
const maxBytes=1024*1024
const maxIssues=100
class Problem extends Error {}
function need(ok,reason='FORMAT'){if(!ok)throw new Problem(reason)}
const bounded=s=>need(s.length<=maxBytes&&new TextEncoder().encode(s).length<=maxBytes,'LIMIT')

// Keep an exact decimal coefficient and scale. Never allocate exponent-sized strings.
function decimal(token) {
  need(token.length<=4096,'LIMIT')
  const [mantissa,e='0']=token.toLowerCase().split('e')
  need(e.length<=64,'LIMIT')
  const [whole,fraction='']=mantissa.replace(/^-/,'').split('.')
  const digits=(whole+fraction).replace(/^0+/,'')
  if(!digits)return '0'
  const coefficient=digits.replace(/0+$/,'')
  const scale=BigInt(e)+BigInt(digits.length-coefficient.length-fraction.length)
  return (token.startsWith('-')?'-':'')+coefficient+'e'+scale.toString()
}
function numberInfo(token) {
  const key=decimal(token),rounded=Number(token)
  const risk=!Number.isFinite(rounded)||Number.isInteger(rounded)&&!Number.isSafeInteger(rounded)||decimal(String(rounded))!==key
  return {key,rounded,risk}
}

// JSON.parse verifies the grammar. The second pass substitutes a private index for
// every number outside a string. It works even without reviver context.source.
function indexed(raw,numbers) {
  JSON.parse(raw)
  const stack=[]
  let count=0
  const replaced=raw.replace(/"(?:[^"\\]|\\.)*"\s*:?|[{}\[\]]|-?\d+(?:\.\d+)?(?:[Ee][+-]?\d+)?/g,token=>{
    need(++count<=100000,'LIMIT')
    if(token[0]==='"'){
      if(token.endsWith(':')) {
        const key=JSON.parse(token.slice(0,-1))
        const keys=stack.at(-1)
        need(!keys.has(key),'DUPLICATE_KEY')
        keys.add(key)
      }
    } else if(token==='{'||token==='[') {
      need(stack.length<38,'LIMIT')
      stack.push(new Set())
    } else if(token==='}'||token===']')stack.pop()
    else {
      numbers.push(token)
      return String(numbers.length-1)
    }
    return token
  })
  return JSON.parse(replaced)
}

function channelResult(raw,numbers) {
  const x=indexed(raw,numbers)
  need(object(x))
  if(own(x,'content')&&!own(x,'jsonrpc'))return x
  need(x.jsonrpc==='2.0'&&own(x,'id')&&(typeof x.id==='string'||typeof x.id==='number'||x.id===null)&&
    !own(x,'method')&&own(x,'error')!==own(x,'result'),'RPC_FORMAT')
  if(own(x,'error')){
    need(object(x.error)&&typeof x.error.code==='number'&&Number.isSafeInteger(Number(numbers[x.error.code]))&&
      !numberInfo(numbers[x.error.code]).risk&&
      typeof x.error.message==='string','RPC_FORMAT')
    return null
  }
  need(object(x.result),'RPC_FORMAT')
  return x.result
}

function diff(left,right,tokens,localPaths,parsedInput) {
  const issues=[],cache=new WeakMap(),numbers=new Map()
  const summary={differences:0,precision:0,omitted:0}
  let nodes=0
  function numeric(i) {
    if(!numbers.has(i))numbers.set(i,numberInfo(tokens[i]))
    return numbers.get(i)
  }
  // Canonical members are compared as multisets, retaining duplicate counts.
  function signature(x) {
    if(typeof x==='number')return numeric(x).key
    if(x===null||typeof x!=='object')return JSON.stringify(x)
    if(cache.has(x))return cache.get(x)
    const value=Array.isArray(x)?'['+x.map(signature).join(',')+']':
      '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+signature(x[k])).join(',')+'}'
    cache.set(x,value)
    return value
  }
  function permutation(a,b) {
    if(a.length!==b.length||a.length<2)return false
    const av=a.map(signature),bv=b.map(signature)
    if(av.every((k,i)=>k===bv[i]))return false
    av.sort();bv.sort()
    return av.every((k,i)=>k===bv[i])
  }
  function walk(a,b,path,pointer,field,depth) {
    need(depth<=32&&++nodes<=12000,'LIMIT')
    const text=kind(a),structured=kind(b)
    function add(code,source='both') {
      if(code==='PRECISION')summary.precision++
      else summary.differences++
      if(issues.length===maxIssues){summary.omitted++;return}
      issues.push({code,path,text,structured,source,...(localPaths?{pointer}:{})})
    }
    if(a===missing)return add('STRUCTURED_ONLY','structuredContent')
    if(b===missing)return add('TEXT_ONLY','text')
    if(text!==structured)return add('TYPE')
    if(text==='number'){
      const x=numeric(a),y=numeric(b)
      if(x.key!==y.key&&!(parsedInput&&x.rounded===y.rounded))add('NUMBER')
      if(x.risk||y.risk)add('PRECISION',x.risk&&y.risk?'both':x.risk?'text':'structuredContent')
      return
    }
    if(text==='array') {
      if(a.length!==b.length)add('ARRAY_SIZE')
      else if(permutation(a,b)){add('ARRAY_ORDER');return}
      for(let i=0;i<Math.max(a.length,b.length);i++)
        walk(i<a.length?a[i]:missing,i<b.length?b[i]:missing,path+'['+i+']',pointer+'/'+i,field,depth+1)
      return
    }
    if(text==='object') {
      const keys=[...new Set([...Object.keys(a),...Object.keys(b)])].sort()
      for(const [i,k] of keys.entries()){
        const next=localPaths?pointer+'/'+k.replaceAll('~','~0').replaceAll('/','~1'):''
        need(next.length<=4096,'LIMIT')
        walk(own(a,k)?a[k]:missing,own(b,k)?b[k]:missing,path+'.k'+(i+1),next,k,depth+1)
      }
      return
    }
    if(a!==b)add(text==='string'&&unitField(field)?'UNIT':'VALUE')
  }
  walk(left,right,'$','','',0)
  return {issues,summary}
}

const produced=new WeakSet()
function freeze(x) {
  if(object(x)||Array.isArray(x)){for(const child of Object.values(x))freeze(child);Object.freeze(x)}
  return x
}
export function checkConsistency(input,{localPaths=false}={}) {
  const parsedInput=typeof input!=='string'
  const numberSource=parsedInput?'PARSED':'RAW'
  function report(status,gate,reason,fields={}) {
    const r=freeze({format:'mcp-consistency/1',status,gate,reason,numberSource,localPaths:localPaths===true,
      isError:null,textMode:'ABSENT',structured:false,summary:{differences:0,precision:0,omitted:0},issues:[],...fields})
    produced.add(r)
    return r
  }
  try {
    need(typeof localPaths==='boolean')
    const raw=parsedInput?JSON.stringify(input,(_,v)=>{
      need(['string','number','boolean','object'].includes(typeof v)&&(typeof v!=='number'||Number.isFinite(v)))
      return v
    }):input
    need(typeof raw==='string')
    bounded(raw)
    const tokens=[]
    const result=channelResult(raw,tokens)
    if(!result)return report('INCONCLUSIVE','REVIEW','RPC_ERROR')
    const shape=checkChannels(result)
    need(shape.status!=='INVALID',shape.reason)
    const meta={isError:shape.isError,textMode:shape.text,structured:shape.structured}
    if(shape.text==='AMBIGUOUS')return report('INVALID','INVALID','DUPLICATE_KEY',meta)
    if(shape.text!=='JSON_OBJECT'||!shape.structured)
      return report('INCONCLUSIVE','REVIEW',shape.isError?'TOOL_ERROR':shape.text==='JSON_OBJECT'?'NO_STRUCTURED':shape.text,meta)
    const left=indexed(result.content.find(x=>x.type==='text').text,tokens)
    const comparison=diff(left,result.structuredContent,tokens,localPaths,parsedInput)
    const {differences,precision}=comparison.summary
    const fields={...meta,...comparison}
    if(differences)return report('DIFFERENT','FAIL','MISMATCH',fields)
    if(precision&&parsedInput)return report('INCONCLUSIVE','REVIEW','PRECISION',fields)
    if(shape.isError)return report('MATCH','REVIEW','TOOL_ERROR',fields)
    if(precision)return report('MATCH','REVIEW','PRECISION',fields)
    return report('MATCH','PASS','EQUAL',fields)
  } catch(e) {
    return report('INVALID','INVALID',e instanceof Problem?e.message:'FORMAT')
  }
}

const descriptions={
  FORMAT:['请使用单个 CallToolResult，并检查 content、structuredContent 和 isError 的类型。','Use one CallToolResult and check the types of content, structuredContent and isError.'],
  RPC_FORMAT:['请提供一份完整的 JSON-RPC 响应，包含 id 及 result 或 error。','Supply one JSON-RPC response containing an id and either a result or an error.'],
  LIMIT:['样本超过处理上限。按记录缩小范围并保留两个通道的对应关系。','The sample exceeds a limit. Split by record and keep both channels aligned.'],
  DUPLICATE_KEY:['对象包含重复字段。先确定序列化来源并移除重复定义。','An object contains duplicate keys. Resolve the serializer ambiguity before comparing.'],
  RPC_ERROR:['收到 RPC 错误。先核对请求和服务日志，再采集业务响应。','An RPC error was returned. Review the request and server logs before collecting a result.'],
  TOOL_ERROR:['工具报告业务错误。使用独立错误用例核对错误标志和恢复指引。','The tool reported an error. Check the flag and recovery instructions in a separate error case.'],
  ABSENT:['缺少文本块。核对只读取文本的客户端是否需要 JSON 表示。','No text block was found. Check whether text-only clients require a JSON representation.'],
  MULTIPLE:['存在多个文本块。先选定对应完整业务结果的单个 JSON 对象。','Multiple text blocks are present. Identify the single JSON object representing the full result.'],
  FREE_TEXT:['文本无法直接解析成 JSON。核对实际文字或提供同一对象的 JSON 文本。','The text is not standalone JSON. Review the prose or provide a JSON rendering of the same object.'],
  NON_OBJECT:['文本顶层是标量或数组。先确认对象封装方式。','The text contains a scalar or array. Check how the result should be wrapped.'],
  NO_STRUCTURED:['没有结构化对象。检查服务是否需要同时提供 structuredContent。','The structured object is absent. Check whether the service should include structuredContent.'],
  NUMBER:['数值不同。核对聚合范围、取整顺序与舍入规则。','Numeric values differ. Check aggregation scope and rounding order.'],
  PRECISION:['数字可能超出客户端精度。保留 JSON 原文对照。长编号和精确金额可按契约改用字符串。','Client number conversion may lose precision. Compare raw JSON and consider strings for exact IDs or amounts.'],
  UNIT:['单位或币种不同。统一单位标识，核对换算时点与换算比例。','Units or currencies differ. Align labels and verify the conversion time and ratio.'],
  VALUE:['内容不同。核对两侧数据快照及文本格式化规则。','Values differ. Check snapshot timing and text formatting.'],
  TYPE:['类型不同。检查序列化过程是否将数字、布尔值或空值转成字符串。','Types differ. Check whether serialization turned numbers, booleans or null into strings.'],
  TEXT_ONLY:['字段仅见于文本。核对结构化对象的字段映射和过滤条件。','A field appears only in text. Check structured field mapping and filters.'],
  STRUCTURED_ONLY:['字段仅见于结构化对象。检查文本投影和可公开字段范围。','A field appears only in structured content. Check text projection and disclosure rules.'],
  ARRAY_SIZE:['数组长度不同。对照页码、分页上限和筛选条件。','Array sizes differ. Compare pages, page limits and filters.'],
  ARRAY_ORDER:['数组成员与重复次数相同，顺序不同。约定稳定的排序键和并列规则。','Array members and multiplicities match but order differs. Define stable sort keys and tie breakers.'],
  EQUAL:['两种表示一致。业务值的正确性可用独立验收计划核对。','Both representations agree. Use an independent plan to verify business correctness.'],
  MISMATCH:['先确认权威数据和各通道允许公开的字段，再从同一快照生成两种表示。','Confirm the authoritative data and disclosure scope, then generate both representations from one snapshot.']
}
export function advice(code,lang='zh') {
  if(!['zh','en'].includes(lang)||typeof code!=='string'||!own(descriptions,code))throw Error('INVALID_CODE')
  return descriptions[code][lang==='en'?1:0]
}
function display(path) {
  // Optional private JSON Pointer. Keep Markdown metacharacters and controls inert.
  return JSON.stringify(path).replace(/[`|<>&\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))
}
export function markdown(report,lang='zh',{localPaths=false}={}) {
  if(!produced.has(report)||!['zh','en'].includes(lang)||typeof localPaths!=='boolean'||localPaths&&!report.localPaths)
    throw Error('INVALID_REPORT')
  const t=(zh,en)=>lang==='en'?en:zh
  const s=report.summary
  const lines=['# '+t('MCP 返回通道一致性','MCP result consistency'),'',
    t('判定 ','Gate ')+report.gate+' · '+report.status+' · '+report.reason,'',
    t('差异 '+s.differences+' 项，精度提示 '+s.precision+' 项。','Differences '+s.differences+' · Precision warnings '+s.precision),'',
    advice(report.reason,lang),'']
  if(report.numberSource==='PARSED')lines.push(t('输入已经解析。请使用原始 JSON 文件核对未舍入数字。','Input was already parsed. Use the original JSON file to check unrounded numbers.'),'')
  if(report.issues.length) {
    if(localPaths)lines.push(t('本机明细包含原始字段名，分享前请重新生成匿名报告。','Local details contain original keys. Regenerate a masked report before sharing.'),'')
    lines.push(t('| 匿名位置 | 问题 | 文本类型 | 结构化类型 | 来源 |','| Location | Issue | Text type | Structured type | Source |')+
      (localPaths?' JSON Pointer |':''),'| --- | --- | --- | --- | --- |'+(localPaths?' --- |':''))
    for(const row of report.issues) {
      const fields=[row.path,row.code,row.text,row.structured,row.source]
      if(localPaths)fields.push('`'+display(row.pointer)+'`')
      lines.push('| '+fields.join(' | ')+' |')
    }
    lines.push('')
    if(s.omitted)lines.push(t('仅列出前 100 项，另有 '+s.omitted+' 项。','Showing the first 100 findings. Additional findings '+s.omitted+'.'),'')
    lines.push('## '+t('复核建议','Follow-up checks'),'')
    const codes=new Set(report.issues.map(r=>r.code))
    if(report.isError)codes.add('TOOL_ERROR')
    codes.delete(report.reason)
    for(const code of codes)lines.push('- '+code+' · '+advice(code,lang))
    if(!codes.size)lines.splice(-2)
    else lines.push('')
  }
  return lines.join('\n')
}
