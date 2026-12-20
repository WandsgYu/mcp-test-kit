import {probe} from './probe.mjs'
const $ = selector => document.querySelector(selector)
const url = $('#endpoint'), token = $('#token'), run = $('#run'), save = $('#save')
const summary = $('#summary'), modal = $('dialog')
const root = 'https://github.com/WandsgYu/mcp-test-kit'
let result, active, en = location.search === '?en'
const tr = (zh,english)=> en ? english : zh
function make(tag, text, css=''){
  const el=document.createElement(tag)
  el.textContent=text
  el.className=css
  return el
}
const methods = ['initialize','notifications/initialized','tools/list']
const descriptions = [
  ['协商协议版本，读取服务器能力。','Negotiate the protocol and read server capabilities.'],
  ['向服务器发送初始化完成通知。','Send the initialized notification.'],
  ['获取工具列表，检查每个工具的输入格式。','Discover tools and check their input schemas.']
]
const hints = {
  INVALID_URL:'请使用 HTTPS 地址，或本机 HTTP 地址。移除用户名、密码和片段标识。',
  CONNECTION:'请检查地址、证书和跨域配置。目标服务需允许本站的 POST 请求，并暴露 Mcp-Session-Id 头。可用本地 CLI 排查。',
  HTTP_401:'请使用有效的测试令牌。',HTTP_403:'请检查令牌权限及来源白名单。',HTTP_404:'请核对 MCP 路径和会话有效期。',
  HTTP_405:'请检查 POST 路由。旧版 SSE 服务可使用本地 CLI。',HTTP_429:'请求过于频繁，请按服务端限流策略重试。',
  TIMEOUT:'检查代理缓冲和服务响应时间。',CANCELLED:'已停止。',SIZE:'请缩小响应或分页返回工具。',
  MIME:'请返回 application/json 或 text/event-stream。',JSON:'请返回合法 JSON。',ID:'响应 id 需与请求保持相同类型和值。',
  RPC:'检查 JSON-RPC 2.0 响应结构。',ACK:'服务器收到通知后应返回 HTTP 202。',SESSION:'检查会话标识格式。',
  VERSION:'检查双方支持的协议版本。',INIT:'响应需包含 serverInfo 和 capabilities。',CAPABILITY:'服务器未声明 tools 能力。',
  LIST:'检查工具名称及 inputSchema.type。',DUPLICATE:'请为每个工具设置唯一名称。',CURSOR:'检查分页游标是否重复。',EOF:'连接提前关闭，请检查 SSE 分隔符。'
}
function render(steps=[]){
  const rows=methods.map((method,i)=>{
    const group=steps.filter(s=>s.method===method || (i===2 && s.method==='capabilities.tools'))
    const last=group.at(-1)
    const row=make('tr','')
    const state=make('td','')
    const icon=last?make('strong',last.ok?'✓':'×',last.ok?'pass':'fail'):make('span','','dot')
    icon.setAttribute('aria-label',last?(last.ok?'PASS':'FAIL'):'—')
    state.append(icon)
    row.append(state,make('td',last?.method || method),make('td',last?.code || tr(...descriptions[i])),make('td',last?group.reduce((n,s)=>n+s.ms,0)+' ms':'–'))
    return row
  })
  $('tbody').replaceChildren(...rows)
}
function advice(code){
  return tr(hints[code] || '请检查对应步骤的服务器日志和 JSON-RPC 错误码。',code==='CONNECTION'?'Check TLS, URL and CORS. Expose Mcp-Session-Id or run the local CLI.':code==='CANCELLED'?'Stopped.':'Check server logs for this method and error code.')
}
function display(){
  summary.replaceChildren()
  render(result?.steps)
  if(!result)return
  const error=result.steps.find(s=>!s.ok)
  if(error)summary.append(make('p',error.method+' · '+error.code+' — '+advice(error.code),'fail'))
  if(result.ok){
    const detail=make('details','')
    detail.append(make('summary',result.protocol+' · '+result.tools.length+tr(' 个工具',' tools'),'pass'))
    detail.append(make('pre',result.tools.map(t=>t.name).join('\n')))
    summary.append(detail)
  }
  if(result.warnings.length)summary.append(make('p',result.warnings.join(', ')))
}
function translate(){
  document.documentElement.lang=en?'en':'zh-CN'
  document.title='MCP Server Test · '+tr('MCP 连接测试','Console')
  for(const el of document.querySelectorAll('[data-en]')){
    el.dataset.zh??=el.textContent
    el.textContent=en?el.dataset.en:el.dataset.zh
  }
  $('#auth span').textContent=token.hidden?tr('添加令牌','Add token'):tr('移除令牌','Remove token')
  display()
}
$('#lang').onclick=()=>{en=!en;history.replaceState(null,'',en?'?en':location.pathname);translate()}
function clear(){
  result=null
  save.disabled=true
  token.value=''
  token.hidden=true
  $('#auth').setAttribute('aria-expanded','false')
  translate()
}
url.oninput=clear
$('#example').onclick=()=>{clear();url.value='https://mcp.deepwiki.com/mcp';run.focus()}
$('#auth').onclick=()=>{
  token.hidden=!token.hidden
  token.value=''
  $('#auth').setAttribute('aria-expanded',String(!token.hidden))
  if(!token.hidden)token.focus()
  translate()
}
$('form').onsubmit=async e=>{
  e.preventDefault()
  if(active){active.abort();return}
  if(!isSecureContext){
    summary.textContent=tr('请通过 HTTPS 打开测试台。','Open the console over HTTPS.')
    return
  }
  const secret=token.value.trim()
  clear()
  active=new AbortController()
  for(const el of [url,$('#lang'),$('#auth'),$('#example')])el.disabled=true
  $('#run span').textContent=tr('停止测试','Stop')
  summary.textContent=tr('正在连接…','Connecting…')
  const steps=[]
  try{
    result=await probe({url:url.value,token:secret,signal:active.signal,onStep(step){steps.push(step);render(steps)}})
    display()
    save.disabled=false
  }catch{
    summary.textContent=tr('请使用新版浏览器和 HTTPS 访问测试台。','Open the console in a modern browser over HTTPS.')
  }finally{
    active=null
    for(const el of [url,$('#lang'),$('#auth'),$('#example')])el.disabled=false
    $('#run span').textContent=tr('开始测试','Run test')
  }
}
save.onclick=()=>{
  const r=result
  const lines=['# MCP Server Test · '+(r.ok?'PASS':'FAIL'),'',r.startedAt+' · Streamable HTTP · '+(r.protocol||'—'),'','| Method | Result | ms |','|---|---|---:|']
  for(const s of r.steps)lines.push('| '+s.method+' | '+(s.code||'PASS')+' | '+s.ms+' |')
  for(const s of r.steps.filter(x=>!x.ok))lines.push('',advice(s.code))
  lines.push('',...r.warnings,'','## Tools · input schema SHA-256','',...r.tools.map(t=>'    '+t.name+'  '+t.inputSha256))
  const a=make('a','')
  a.href=URL.createObjectURL(new Blob([lines.join('\n')+'\n'],{type:'text/markdown'}))
  a.download='mcp-'+r.startedAt.replace(/[:.]/g,'-')+'.md'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
function show(title,copy,code,path,label){
  $('dialog h2 span').textContent=title
  const link=make('a',label+' ↗')
  link.href=root+path
  link.target='_blank'
  link.rel='noopener noreferrer'
  $('dialog section').replaceChildren(make('p',copy),make('pre',code),link)
  modal.showModal()
}
$('dialog button').onclick=()=>modal.close()
$('#cli').onclick=()=>show($('#cli').textContent,tr('安装 Node.js 22 或更新版本。运行本机示例，再换成自己的地址。','Use Node.js 22 or newer. Run the demo, then replace the URL.'),'git clone '+root+'.git\ncd mcp-test-kit\nnode engine/cli.mjs --demo\nnode engine/cli.mjs --out report https://example.com/mcp','/tree/main/engine',tr('查看 CLI 用法','CLI documentation'))
$('#lab').onclick=()=>show(tr('当整数加上引号','When an integer is quoted'),tr('Windows、macOS、Ubuntu，分别运行 stdio 和 Streamable HTTP。18 组调用中，整数输入全部返回 42。把 19 换成字符串后，服务端记录到两种类型。','Windows, macOS and Ubuntu over stdio and Streamable HTTP. All 18 runs returned 42 for integers. Quoting 19 changed what reached the server.'),'sum("19", 23)\n\nClaude Code 2.1.353  → number → 42\nCodex CLI 0.179.0    → string → isError\nPython SDK 1.30.0    → string → isError\n\n'+tr('Claude Code 使用脚本提供的模型输出。\nCodex 通过 app-server 直调。','Claude Code used scripted model output.\nCodex used direct app-server calls.'),'/tree/main/lab/results',tr('查看 18 组原始记录','View 18 runs'))
translate()
if(!isSecureContext){
  $('#auth').disabled=true
  url.disabled=true
  const secure=make('a',tr('打开 HTTPS 测试台','Open over HTTPS'))
  secure.href='https://mcpservertest.com/'
  summary.append(secure)
  $('#example').disabled=true
}else run.disabled=false
