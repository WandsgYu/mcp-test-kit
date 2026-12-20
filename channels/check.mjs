// No Node imports, DOM access, network calls or persistence.
const absent = Symbol('absent')
const maximum = 1024 * 1024
const maxRows = 2000
const maxDepth = 32
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x)
const kind = x => x === null ? 'null' : Array.isArray(x) ? 'array' : typeof x
const invalid = code => ({
  status:'INVALID', reason:code, isError:null, text:'ABSENT', structured:false, fields:[],
  recommendations:[code === 'LIMIT' ? '缩小样本后按记录分批比较。' : '使用单个 MCP CallToolResult 对象，检查 content、structuredContent 和 isError 的格式。']
})
class Limit extends Error {}

// JSON.parse normally keeps only the last occurrence of duplicate keys.
// Track names per object while skipping quoted strings and all scalar values.
function duplicates(raw) {
  const stack=[]
  const tokens=/"(?:[^"\\]|\\.)*"\s*:?|[{}\[\]]/g
  for (const [part] of raw.matchAll(tokens)) {
    if (part==='{' || part==='[') {
      if (stack.length>=maxDepth+6) throw new Limit()
      stack.push(new Set())
    } else if (part==='}' || part===']') stack.pop()
    else if (part.endsWith(':')) {
      const key=JSON.parse(part.slice(0,-1))
      const seen=stack.at(-1)
      if (seen.has(key)) return true
      seen.add(key)
    }
  }
  return false
}
function textChannel(blocks) {
  const strings=blocks.filter(x=>x.type==='text')
  if (!strings.length) return {mode:'ABSENT'}
  if (strings.length!==1) return {mode:'MULTIPLE'}
  const raw=strings[0].text
  let value
  try { value=JSON.parse(raw) } catch { return {mode:'FREE_TEXT'} }
  if (!object(value)) return {mode:'NON_OBJECT'}
  if (duplicates(raw)) return {mode:'AMBIGUOUS'}
  return {mode:'JSON_OBJECT',value}
}
function segment(name,masks) {
  // Exclude URL, email, markup, control characters, likely credentials and numeric identifiers.
  if (/^[\p{L}_][\p{L}\p{M}0-9_-]{0,47}$/u.test(name)
    && !/(?:\d{7}|^(?:sk-|ghp_|github_pat_|AKIA|eyJ)|^[a-f0-9]{24,}$)/i.test(name)) return '.'+name
  if (!masks.has(name)) masks.set(name,masks.size+1)
  return '.[key-'+masks.get(name)+']'
}
function unsafe(value) {
  return typeof value==='number' && (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)))
}

function compare(left,right,comparable) {
  const fields=[], masks=new Map()
  function visit(a,b,path,depth) {
    if (depth>maxDepth || fields.length>=maxRows || path.length>1000) throw new Limit()
    const text=a!==absent, structured=b!==absent
    const sample=text?a:b
    let issue='MATCH'
    if (!comparable) issue='UNKNOWN'
    else if (!text) issue='STRUCTURED_ONLY'
    else if (!structured) issue='TEXT_ONLY'
    else if (kind(a)!==kind(b)) issue='TYPE_CONFLICT'
    else if (unsafe(a)||unsafe(b)) issue='UNKNOWN'
    else if (Array.isArray(a)) {
      if (a.length!==b.length) issue='ARRAY_LENGTH'
    } else if (!object(a) && a!==b) issue='VALUE_CONFLICT'
    const container=object(sample)||Array.isArray(sample)
    // Container paths appear for missing keys, incompatible shapes, empty sets and array length changes.
    const empty = container && (!text || !Object.keys(a).length) && (!structured || !Object.keys(b).length)
    if (depth && (!container || !['MATCH','UNKNOWN'].includes(issue) || empty)) {
      fields.push({ path,text:!comparable && !text?null:text,structured,issue })
    }
    if (!container || issue==='TYPE_CONFLICT') return
    if (Array.isArray(sample)) {
      const length=Math.max(text?a.length:0,structured?b.length:0)
      if (length>maxRows) throw new Limit()
      for (let i=0;i<length;i++) visit(text && i<a.length?a[i]:absent,structured && i<b.length?b[i]:absent,path+'['+i+']',depth+1)
    } else {
      const names=new Set([...(text?Object.keys(a):[]),...(structured?Object.keys(b):[])])
      if (names.size>maxRows) throw new Limit()
      for (const name of [...names].sort()) {
        visit(text && Object.hasOwn(a,name)?a[name]:absent,structured && Object.hasOwn(b,name)?b[name]:absent,path+segment(name,masks),depth+1)
      }
    }
  }
  if (left!==absent || right!==absent) visit(left,right,'$',0)
  return fields
}
function advise(status,text,structured,isError,fields) {
  const tips=[]
  if (status==='MATCH') tips.push('保留同一业务对象生成两种表示的方式。用目标客户端复测实际收到的工具结果。')
  if (status==='DIFFERENT') {
    tips.push('先确认权威业务数据和允许公开的字段，再由同一个对象生成 structuredContent 与 JSON 文本块。')
    if (fields.some(x=>x.issue==='ARRAY_LENGTH' || x.path.includes('['))) tips.push('按位置比较数组前，先核对两侧排序、分页范围和记录标识。')
  }
  if (text==='MULTIPLE') tips.push('多个文本块用途可能不同。请单独选择一份完整的 JSON 对象文本进行比较。')
  if (text==='AMBIGUOUS') tips.push('文本对象存在重复键。消除重复键后重新比较。')
  if (text==='FREE_TEXT' || text==='NON_OBJECT') tips.push('请结合实际客户端记录核对文字含义。需要逐字段比较时，可将同一对象序列化为单个 JSON 文本块。')
  if (!structured || text==='ABSENT') tips.push('目前缺少可对照的表示。根据目标客户端实际读取的通道决定是否补充。')
  if (text==='JSON_OBJECT' && structured && fields.some(x=>x.issue==='UNKNOWN')) tips.push('对超出安全整数范围的标识或金额，建议按约定使用字符串后再比对。')
  if (isError) tips.push('单独复测错误分支，确保业务错误码和可读原因都能到达调用方。')
  return tips
}

export function checkChannels(input) {
  try {
    let result=input
    if (typeof input==='string') {
      if (input.length>maximum) throw new Limit()
      result=JSON.parse(input)
      if (duplicates(input)) return invalid('DUPLICATE_KEY')
    } else {
      const raw=JSON.stringify(input)
      if (!raw) return invalid('FORMAT')
      if (raw.length>maximum) throw new Limit()
    }
    if (!object(result) || !Array.isArray(result.content) ||
      !result.content.every(x=>object(x) && typeof x.type==='string' && (x.type!=='text'||typeof x.text==='string')) ||
      ('isError' in result && typeof result.isError!=='boolean') ||
      ('structuredContent' in result && !object(result.structuredContent))) return invalid('FORMAT')
    const channel=textChannel(result.content)
    const text=channel.mode,structured=Object.hasOwn(result,'structuredContent'),isError=result.isError===true
    const comparable=text==='JSON_OBJECT' && structured
    const fields=compare(channel.value ?? absent,structured?result.structuredContent:absent,comparable)
    const status=!comparable?'INCONCLUSIVE':fields.some(f=>!['MATCH','UNKNOWN'].includes(f.issue))?'DIFFERENT':
      fields.some(f=>f.issue==='UNKNOWN')?'INCONCLUSIVE':'MATCH'
    return {status,isError,text,structured,fields,recommendations:advise(status,text,structured,isError,fields)}
  } catch (e) {
    return invalid(e instanceof Limit?'LIMIT':'FORMAT')
  }
}
