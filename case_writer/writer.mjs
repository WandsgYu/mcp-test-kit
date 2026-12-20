import { program, approve, requireInput } from '../selection/model.mjs'
import { createProvider } from '../llm_provider/index.mjs'

const instruction='把输入的需求改写成用户口吻的一句中文疑问句。保留主体、动作、全部输入条件和阿拉伯数字。直接询问数据，不作答，不写解释、函数名或代码。只能输出一句话，以问号结尾。'
const unsafe=/[\p{C}<>\u0060{}\\]|:\/\/|www\.|@|(?:\d{1,3}\.){3}\d{1,3}|[a-z0-9_+/-]{32,}|(?:password|secret|token|api[_ -]?key|bearer|authorization|cookie|密码|密钥|凭证|令牌|忽略指令|系统提示|system prompt|ignore previous)/iu
const canonical = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
const leaves = x => typeof x==='object' && x!==null ? Object.values(x).flatMap(leaves) : [x]
const inputs = args => leaves(args).map(v=>String(v).normalize('NFKC'))

function containsName(text,names) {
  const simple=canonical(text)
  return names.some(name=>canonical(name)?simple.includes(canonical(name)):text.includes(name))
}
function answers(test) {
  return (test.expect??[]).flatMap(({path,...rule})=>leaves(rule))
    .concat(test.rpcError??[]).map(String).filter(Boolean)
}
function reveals(text,test,forbidden=answers(test)) {
  const args=inputs(test.args)
  const simple=canonical(text)
  return forbidden.some(x=>!args.includes(x) && canonical(x) && simple.includes(canonical(x)))
}

// Only a role description and user-supplied literal values leave the process.
export function brief(test,definitions,forbidden) {
  const f=definitions.find(d=>d.function.name===test.tool).function
  const names=definitions.map(d=>d.function.name)
  const description=f.description.normalize('NFKC').split(/(?:[,;。.]?\s*(?:返回|输出|结果为|returns?\b|outputs?\b))|[。;\r\n]/i)[0]
    .replace(/\d+\s*(?:至|到|~|-)\s*\d+\s*(天|日|周|小时|月|年)/gu,'若干$1').trim()
  const values=inputs(test.args)
  if(!description||description.length>400||unsafe.test(description)||containsName(description,names)||reveals(description,test,forbidden))
    return null
  if(values.length>12 || values.some(v=>!v||v.length>80||unsafe.test(v)||containsName(v,names)||reveals(v,test,forbidden)))return null
  const conditions=Object.entries(test.args).map(([key,value])=>{
    const hint=f.parameters.properties?.[key]?.description
    return {condition:typeof hint==='string'&&hint.length<=90&&!unsafe.test(hint)&&!reveals(hint,test,forbidden)&&
      !containsName(hint,names)?hint:'',values:inputs(value)}
  })
  const direct=conditions.length===1 && /天/.test(conditions[0].condition) && /^\d+$/.test(values[0]) &&
    /若干[日天]/.test(description) && values.length===1
  return direct ? {需求:description.replace(/\s*若干[日天]/,' '+values[0]+' 天')} :
    {需求:description,...conditions.length?{条件:conditions}:{}}

}

export function screen(raw,test,names,forbidden) {
  if(typeof raw!=='string'||raw.length>240)return 'FORMAT'
  const text=raw.trim().normalize('NFKC')
  if(text.length<4||unsafe.test(text)||!/^([^?。!\r\n]+)\?$/u.test(text)||!/[\p{Script=Han}]/u.test(text))return 'FORMAT'
  if(/(调用|函数|工具|接口|字段|模型|参数|失败|错误|异常|未能|不成功|出错|不支持|重试|无效|无访问权限|不存在|报错|暂无结果|故障|不可用|服务中断|拒绝|抱歉|无法|无权|超时|答案|正确结果|预期|预计结果|error|failed|exception|undefined|refus|sorry|missing|forbidden|unavailable|timeout|invalid|denied)/iu.test(text))return 'NON_QUESTION'
  if(containsName(text,names))return 'NAME'
  if(reveals(text,test,forbidden))return 'ANSWER'
  const values=inputs(test.args)
  if(/[零〇一二两三四五六七八九十百千万亿]{2,}/u.test(text) && !values.some(v=>/[零〇一二两三四五六七八九十百千万亿]{2,}/u.test(v)))return 'EXTRA_NUMBER'
  if(values.some(v=>!text.includes(v)))return 'INPUT_MISSING'
  if((text.match(/\d+(?:\.\d+)?/g)??[]).some(n=>!values.some(v=>(v.match(/\d+(?:\.\d+)?/g)??[]).includes(n))))return 'EXTRA_NUMBER'
  return null
}

export function localProvider({authorized,port,model,count}) {
  requireInput(authorized===true&&typeof port==='string'&&/^[1-9]\d{3,4}$/.test(port)&&+port>=1024&&+port<=65535,'LOCAL_MODEL_REQUIRED')
  return createProvider({endpoint:'http://127.0.0.1:'+port+'/v1',model,maxRequests:count,maxRetries:0,
    maxTokens:160,timeoutMs:60000})
}

export async function draft(setup,provider) {
  const {plan,definitions,template}=setup
  const document=structuredClone(template)
  const names=definitions.map(d=>d.function.name)
  const forbidden=plan.cases.flatMap(answers)
  const report={format:'mcp-case-draft/1',startedAt:new Date().toISOString(),provider:provider.info,
    planHash:template.planHash,catalogHash:template.catalogHash,mcpCalls:0,rows:[]}
  let aborted=false
  for(const [index,test] of plan.cases.entries()) {
    const row={number:index+1,status:'SKIPPED'}
    report.rows.push(row)
    if(aborted)continue
    const summary=brief(test,definitions,forbidden)
    if(!summary){row.status='REVIEW_INPUT';continue}
    try {
      const result=await provider.chat({messages:[
        {role:'system',content:instruction},{role:'user',content:JSON.stringify(summary)}
      ]})
      row.usage=result.usage
      row.ms=result.durationMs
      row.model=typeof result.model==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}$/.test(result.model)?result.model:null
      const rejected=result.toolCalls?.length?'TOOL_CALL':screen(result.text,test,names,forbidden)
      if(rejected){row.status=rejected;continue}
      document.questions[index].text=result.text.trim()
      row.status='DRAFT'
    } catch(error) {
      row.status='ERROR'
      row.code=/^PROVIDER_[A-Z0-9_]{1,64}$/.test(error.message)?error.message:'PROVIDER_FAILED'
      aborted=true
    }
  }
  report.usage=provider.stats()
  report.drafted=report.rows.filter(r=>r.status==='DRAFT').length
  report.complete=report.drafted===plan.cases.length
  if(report.complete)approve(setup,document)
  return {document,report}
}
export {program}
