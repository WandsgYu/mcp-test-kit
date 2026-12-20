# 网站、API 与 MCP 的离线业务核对

一个页面显示每千克 72.15 元，API 按吨报价 72150 元，MCP 按吨报价 72150.01 元。把三个数字直接做相等判断会标出两个差异。按每吨换算，并允许 0.01 元差额，三边一致。

[本地演示](example/report.md) 的三个文件均是手写合成样本。价格和库存数字参考[公开合成铜市场](../acceptance/server.mjs)，报价尾差、库存偏差、发运冲突、字段缺失和过期时点均为演示构造。没有抓取网站，也没有调用在线 API 或 MCP。

## 运行

Node.js 22 及以上，无第三方依赖。在仓库根目录运行。

```sh
node --test parity/test.mjs
node parity/cli.mjs --demo
node parity/cli.mjs --map parity/example/two.json --api parity/example/api.json --mcp parity/example/mcp.json --json
```

后两个命令都包含故意保留的差异，预期退出 1。CLI 支持 --web、--api、--mcp 中任意两份或全部三份。--map 指向人工审核的映射，--json 输出机器结果，--en 切换英文 Markdown。支持标准输出重定向。输入仅用本机已脱敏的普通文件。请勿传入包含凭证、客户身份或访问链接的路径。

| 退出码 | 判定 |
| --- | --- |
| 0 | 所有检查一致 |
| 1 | 已有可比较的业务差异或基准冲突 |
| 2 | 输入、路径或映射不合法 |
| 3 | 有缺失、时间错位或容差边界，尚无可明确归因的偏差 |

## 三步制作映射

1. 在相同账号权限、筛选范围和业务批次下取得各自获准的样本，单独导出本地 JSON。对于表格先按稳定的业务标识对齐记录，避免按不同排序的第一个元素比较。
2. 对照[三方映射](example/map.json)或[两方映射](example/two.json)，为每个业务指标建立一项检查。所有 paths、units、asOf 必须明确列出本次导入的全部来源。路径用点号连接，数组从零开始，如 `items.0.stock`。不解释表达式、脚本、JSONPath 或网络地址。
3. 在本地按报告序号回看映射和原值。可分享的报告只保留来源、序号、状态、差额方向及处理建议，不带实际值、字段名、单位、时点或路径。

```json
{
  "checks": [
    {
      "type": "number",
      "paths": {"web":"price","api":"quote.value","mcp":"result.structuredContent.price"},
      "units": {"web":"unit","api":"quote.currencyUnit","mcp":"result.structuredContent.unit"},
      "factors": {"CNY/kg":1000,"CNY/t":1,"元/吨":1},
      "asOf": {"web":"at","api":"asOf","mcp":"result.structuredContent.time"},
      "maxSkewMs":3000,
      "absolute":0.01
    }
  ]
}
```

## 规则

- 类型支持 number、text、boolean、timestamp。数值字符串与数值分开处理，文本逐字符精确比较。字段缺失、显式 null 和类型不符分别标注。
- 只有数字可配置单位与容差。单位值按大小写匹配 factors，原值乘对应系数，至少一个系数为 1。示例以元/吨为基准，元/千克乘 1000。系数由操作者提供，仅用于同比例换算。未映射的单位保持不可比。不配置时按同一单位处理。
- 单项比较按网站、API、MCP 的固定顺序两两配对。对 A → B，允许差额为 `max(absolute, relative × |A|)`，边界等于容差时通过。relative 取 0 至 1，百分之一填写 0.01，默认两项均为零。A 为零时只看绝对容差。保留原始 JSON 数字，通过十进制整数和指数运算处理舍入边界。
- asOf 为业务时点而非测试上传时间。使用带 Z 或时区偏移的 ISO 时间，如 2026-12-20T16:00:00+08:00。可选小数秒，最多三位。maxSkewMs 为允许相差的整数毫秒，最多一天，默认零。时点超差时跳过该配对的值判定。timestamp 直接比较时点。省略 asOf 时不做数据新鲜度检查。
- 三方模式先查网站与 API。二者在可比较条件下已冲突则标为 BASELINE_CONFLICT。二者一致、MCP 同时偏离二者才给出 MCP_DEVIATION。MCP 仅与其中一方超差时标为 BORDERLINE。两方有差异时给出 DIFFERENT。数值一致无法证明来源本身正确。
- 数组与对象不整体比对。每项指向一个标量。最多 100 项、每份文本最多 1048576 个 UTF-16 码元，CLI 文件另限 1 MiB，深度最多 40、每份最多 50000 个值。拒绝重复键和危险路径。数字底数最长 48 个字符，指数绝对值最多 100。

## 网页接入

[compare.mjs](compare.mjs) 直接使用浏览器原生 ES 模块，传入 JSON 原文以保留重复键与数字精度。调用方负责提供文本，不需要任何上传接口。模块不依赖 Node、DOM 或网络 API。优先使用 textContent 展示输出。

```js
import { compare, markdown, ParityError } from './compare.mjs'

try {
  const report = compare(mappingText, {web:webText, api:apiText, mcp:mcpText})
  result.textContent = markdown(report, 'zh')
} catch (error) {
  result.textContent = error instanceof ParityError ? error.message : 'INPUT_ERROR'
}
```

返回格式为 mcp-parity/1。report.rows[].pairs 保留配对左右来源、状态，以及可比较数字的方向与单位换算标记。report.rows[].issues 保留具体缺失或格式错误的来源。report.counts 汇总状态，passed 与 total 可直接用于界面计数。

## 官网采集

[多端数据核对](https://mcpservertest.com/parity/)默认使用 [live](live/report.md) 的三份合成行情实测记录。浏览器本地选择两到三份 JSON 即可导入。没有映射时按相同路径取字段并保留缺失项。所有记录按业务主键排序后再比对数组。每个值都应是可独立对比的数字、布尔值或字符串。单位换算、时点窗口、容差和不同路径使用手写映射。点击行标题查看明细，展开映射区下载文件。导出报告按序号标记，省略各字段名和返回值。

| 采集 | 原件 | 方法 |
|---|---|---|
| [网站](https://mcpservertest.com/market/) | [web.json](live/web.json) | ego 浏览器读取页面显示的数字、单位和业务日期 |
| [API](https://mcpservertest.com/market/data.json) | [api.json](live/api.json) | HTTPS GET 静态 JSON 快照 |
| [MCP](https://mcpservertest.com/mcp) | [mcp.json](live/mcp.json) | 协商版本和两页目录比对后，逐个发出五次 tools/call，校对结构化与文本返回 |

三方都使用同一日合成行情。网页和 JSON 快照分别维护，MCP 净入库量由到货减发运得到。采集时间见 [trace.json](live/trace.json)。样本中的网页和 API 数据专为演练制作。使用离线 CLI 复核原件。

```sh
node parity/cli.mjs --map parity/live/map.json --web parity/live/web.json --api parity/live/api.json --mcp parity/live/mcp.json
```

相同字段结构可用 `node mcptest.mjs parity --auto --api api.json --mcp mcp.json`。自动模式合并全部简单路径，最多 100 个字段。嵌套结构不同或字段含点号时，先在本机整理并手动指定映射。
