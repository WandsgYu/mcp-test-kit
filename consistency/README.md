# MCP 双通道结果核对

一次工具调用可能同时返回 `content[].text` 里的 JSON 和 `structuredContent`。客户端可能读取其中任一表示。此工具在本地检查两份结果是否一致，分别报告数值差异、单位、字段存在性、数组顺序和数字精度风险。

[合成输入](example.json) · [中文报告](example.zh.md) · [English](example.en.md) · [本机夹具证据](evidence.json)

## 命令行

在仓库根目录使用 Node.js 22+。无第三方包。输入为一个 UTF-8 JSON 文件，接受直接 CallToolResult 或完整 JSON-RPC 响应。请使用收到的原始 JSON，跳过会将数字舍入的格式化步骤。

```sh
node consistency/cli.mjs consistency/example.json
node consistency/cli.mjs consistency/example.json --lang en
node consistency/cli.mjs - --json < consistency/example.json
node consistency/cli.mjs consistency/example.json --local-paths
```

以上例子都能发现差异，预期退出 1。默认输出匿名 Markdown。加 `--json` 可获得机器结果。只有主动加 `--local-paths` 时才输出原始字段名组成的 JSON Pointer，请在自己设备上查看，避免写入共享日志。输入损坏、文件超限或读取失败均退出 2。

| 退出码 | gate | 建议发布流程 |
| --- | --- | --- |
| 0 | PASS | 双侧可比较、值一致且没有已识别的精度风险，继续业务判据检查 |
| 1 | FAIL | 检出确定差异，核对哪一侧符合业务要求 |
| 2 | INVALID | 输入格式、重复键、编码或资源限制问题，重新获取有效样本 |
| 3 | REVIEW | 自由文本、缺少可比较通道、多个文本块、工具或 RPC 错误、精度风险等情况，人工检查 |

若两侧都返回了业务错误且内容不同，保留 FAIL 与 isError。即使两侧同步返回了错误业务值，一致性也可以通过。使用独立的 universal 验收计划核对标准答案。

## 浏览器与 Node 接入

静态站点发布时保留 `consistency/check.mjs` 与 `channels/check.mjs` 的相对目录。两者都不依赖 Node，无网络请求。网页建议从用户选择的原始文件读取，不把响应加入网址或持久存储。若上游保存的是 SSE 流，先选择相应调用 ID 的完整 JSON 数据帧。

```js
import {checkConsistency, markdown, advice} from './consistency/check.mjs'

async function show(file, output, localPaths = false, lang = 'zh') {
  if (file.size > 1048576) throw Error('LIMIT')
  const raw = new TextDecoder('utf-8', {fatal:true}).decode(await file.arrayBuffer())
  const report = checkConsistency(raw, {localPaths})
  output.textContent = markdown(report, lang, {localPaths})
  return {gate:report.gate, next:advice(report.reason, lang)}
}
```

- `checkConsistency(input, {localPaths:false})` 同步返回冻结对象 `mcp-consistency/1`。input 首选 JSON 原文。传入已解析对象时 numberSource 为 PARSED，无法恢复此前丢失的数字。遇到两侧舍入后相同且存在精度风险的结果，返回 INCONCLUSIVE 和 REVIEW。
- `status` 是表示层的 MATCH、DIFFERENT、INCONCLUSIVE 或 INVALID。gate 用于自动化分流，reason 给出固定原因码。summary 包含差异数 differences、精度提示数 precision 和未展开的发现数 omitted。
- `issues[]` 包含 code、path、text、structured 和 source。text 与 structured 是两侧的数据类型，absent 表示字段不存在。source 标记字段所在通道或出现精度风险的通道。值冲突使用 both，权威来源由业务契约决定。
- `markdown(report, 'zh'|'en', {localPaths:false})` 使用本模块生成的原始报告对象。只有核对及渲染两步同时明确选择明文定位时，Markdown 才显示 pointer。私密模式的报告对象已经含有原始字段路径，分享 JSON 时请从原始输入重新生成匿名版。
- `advice(code, lang)` 提供固定中英文建议，支持报告 reason 和每项 code。默认报告不回显响应值、ID、各层原始键名及元数据。差异数量、数组下标和类型仍能反映业务结构。

## 比较规则

现有 [channels](../channels/check.mjs) 负责内容块形态、重复字段和文本可比性检查。此模块保留原始数字词法、核对 RPC 信封并按通道重做精确值比较。与 [客户端回传](../raw_client/guard.mjs) 的观察层次不同，此处只使用同一份响应中的两个表示。

1. 文本通道需恰有一个 text 块且能单独解析为 JSON 对象。不会猜测自然语言、代码围栏或多块拼接的含义。重复键，包括转义后同名的键，拒绝用最后出现的值覆盖。
2. 对象忽略键序。每层使用两侧键名并集按 JavaScript 默认字符串顺序排列，分别编号 k1、k2 等。数组按零起始下标定位。位置只在该份样本内有效。私密模式使用 JSON Pointer 并转义斜杠和波浪号。
3. 数字按十进制有效数字和十进制指数精确归一。1、1.0 和 10e-1 等价，负零按零处理。异值报告 NUMBER。超出安全整数、非有限转换或转成 JavaScript Number 再写回会改变十进制数值时标记 PRECISION。该规则关注可见的往返变化，不判定每个小数的底层二进制表示。
4. 字符串和布尔值用精确相等，缺失与显式 null 分开。单位与币种标签按字段名识别，包含常见英文后缀及中文单位、币种。标记 UNIT 只定位字符串差异，不进行汇率或计量换算。
5. 数组成员及其重复次数一致、顺序不同，按一个 ARRAY_ORDER 记录，停止展开该数组，避免将整批移动误报为逐项改值。其他数组按位置比较。缺少整棵子树时只记录首个缺失位置，类型冲突也停在该层。精度统计限于实际逐值比较的配对数字。
6. 输入上限为 1 MiB，承接 channels 的 32 层业务路径、2000 行字段检查等限制。每次词法扫描最多 10 万个标记，数字最多 4096 字符，指数部分最多 64 字符。明细最多显示前 100 项，计数覆盖其余已检查项。

## 证据和复测

```sh
node --test consistency/test.mjs
node consistency/demo.mjs
```

demo 以空环境启动本仓库的 [matrix/fixture.mjs](../matrix/fixture.mjs)，通过本机 stdio 完成初始化、工具发现和合成库存调用。前四组直接读取夹具返回的完整 RPC 响应。正常组 PASS。text-drift 与 structured-drift 分别在不同通道出现字符串和数字类型差异，均 FAIL。faulty-both 两侧同时改为字符串，因此一致性 PASS。第五组 edited-local-copy 在读取正常响应后，仅对内存副本中的文本数值加一并替换单位，验证两个通道类型相同但值不同的情形。这一组是明确的人工构造场景。

测试还覆盖非 JSON 文本、缺失通道、深层字段、转义字符、科学计数法、极小数、超大整数、数组重复与排序、匿名路径、错误响应和 CLI 分流。全程使用合成数据和本地文件。
