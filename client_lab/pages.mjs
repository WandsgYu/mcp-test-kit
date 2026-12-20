import { pathToFileURL } from 'node:url'
import { measureCatalogs } from './clients.mjs'

const invalid = '只接受一个分页数组，例如 [4,4]。页数 1 至 8，总工具数 1 至 32。'

export function parsePageSizes(raw) {
  if (typeof raw!=='string'||raw.length>128||
    !/^\s*\[\s*\d{1,2}(?:\s*,\s*\d{1,2}){0,7}\s*\]\s*$/.test(raw)) throw Error(invalid)
  let sizes
  try {sizes=JSON.parse(raw)} catch {throw Error(invalid)}
  const n=sizes.reduce((a,b)=>a+b,0)
  if (n<1||n>32) throw Error(invalid)
  return sizes
}

export function anonymousPages(sizes) {
  let id=0
  return sizes.map(count=>Array.from({length:count},()=> 'item_'+String(++id).padStart(2,'0')))
}

const label = row=>row.client==='pi'?'Pi':'WorkBuddy Code CLI'
const time = row=>new Date(row.timestamp).toISOString().slice(0,19).replace('T',' · ')

export function markdown(sizes,[baseline,control]) {
  const total=sizes.reduce((a,b)=>a+b,0)
  const lines=[
    '# 工具目录首轮可见性报告','',
    '按提交的分页结构重建了 '+total+' 个编号工具，每页数量为 '+sizes.join(' + ')+'。'+
    (control?'另用相同编号和顺序复测了单页目录。':''),
    '',
    '| 客户端 | 分页 | 实际请求页码 | 首轮可见 | 时间（UTC） |',
    '| --- | --- | --- | --- | --- |'
  ]
  const details=[]
  for (const [index,row] of baseline.entries()) {
    const name=label(row)
    const reference=control?.[index]
    for (const r of [row,reference].filter(Boolean)) {
      const titles=name+' '+r.version+'（'+r.mode+'）'
      lines.push('| '+[titles,r.exposure.map(p=>p.count).join(' + '),r.requestedPages.join('、')||'无',r.matched+'/'+r.total,time(r)].join(' | ')+' |')
    }
    const missing=row.exposure.filter(page=>page.missingPositions.length).map(page=>
      '第 '+page.page+' 页第 '+page.missingPositions.join('、')+' 项')
    let text='- **'+name+'** '+(missing.length?missing.join('，')+'未出现在首轮请求中。':'首轮请求包含全部编号工具。')
    if (reference && reference.matched>row.matched) {
      text+='改为单页后可见工具增加了 '+(reference.matched-row.matched)+' 个。建议对该客户端提供单页目录，并用实际工具定义核对首尾两项。'
    } else if (missing.length) {
      text+='请检查客户端工具加载设置、请求时机及工具声明上限。'
    }
    details.push(text)
  }
  const host=baseline[0]
  return [...lines,'','## 结果与建议','',...details,'','## 测量范围','',
    '本轮在 macOS '+host.arch+' 上运行真实命令行客户端，以本机 Streamable HTTP 服务复现分页。所有工具使用相同的匿名空参数 Schema。脚本记录发送给模型接口的首轮工具声明，仅返回固定文本。业务工具调用次数为 0。',
    '',
    '测试仅使用每页工具数量，未连接原服务。原始工具名称、参数定义、鉴权、网络延迟和模型自主选择均在本次测量范围之外。',''].join('\n')
}

async function main(args) {
  if (args.length!==1) throw Error(invalid)
  const sizes=parsePageSizes(args[0])
  const pages=anonymousPages(sizes)
  const catalogs=sizes.length===1?[pages]:[pages,[pages.flat()]]
  const rows=await measureCatalogs(catalogs)
  process.stdout.write(markdown(sizes,rows))
}

if (process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(err=>{
    console.error(err.message===invalid?invalid:'本次测量未完成，请检查 macOS 环境、依赖安装和沙盒权限。')
    process.exitCode=1
  })
}
