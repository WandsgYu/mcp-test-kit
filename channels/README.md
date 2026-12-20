# MCP 返回通道核对

当一条工具响应同时带有 `content[].text` 和 `structuredContent`，可在本地对照两者的字段、类型和取值。只读取一个 MCP CallToolResult。手头是 JSON-RPC 响应时，先取出 `result` 对象。

## 命令行

从项目根目录执行，使用 Node.js 22 或更高版本，无额外依赖。

```sh
node channels/cli.mjs result.json
node channels/cli.mjs < result.json
node --test channels/test.mjs
```

以下合成样本的两份库存数不同。运行后输出 `$.count` 的 `VALUE_CONFLICT`，不会打印库存数。

```sh
node channels/cli.mjs <<'JSON'
{
  "content": [{"type":"text","text":"{\"count\":42,\"unit\":\"件\"}"}],
  "structuredContent": {"count":41,"unit":"件"}
}
JSON
```

| 退出码 | 状态 | 判据 |
|---|---|---|
| 0 | MATCH | 单个文本块可解析为 JSON 对象，两份对象逐字段相同 |
| 1 | DIFFERENT | 存在仅一侧拥有的字段、类型冲突、值冲突或数组长度差异 |
| 2 | INVALID | 输入文件、对象形状、重复外层键或处理上限异常 |
| 3 | INCONCLUSIVE | 缺少可对照的对象、文本含义需要人工判断，或数值无法安全比较 |

## 前端与 Node 共同接口

```js
import { checkChannels } from './channels/check.mjs'

const report = checkChannels(input)
```

`input` 可为原始 JSON 字符串或已解析的普通 JSON 对象。优先提供原始字符串以便识别重复键。模块没有网络请求、日志、持久化和 Node 专用依赖。

- `fields` 给出字段路径、文本可见性 `text`、对象可见性 `structured` 和判据 `issue`。文本可见性为 null 表示无法从文字判断。路径用于展示，数组按下标比较。字段排序不影响判定，数组顺序影响判定。
- `TEXT_ONLY` 和 `STRUCTURED_ONLY` 仅在两份 JSON 对象都可读取时产生。中文句子、Markdown 代码块、多个文本块、非对象 JSON、重复键等情况下，不从自然语言推断丢失字段。缺少通道时列出已知字段并标为 UNKNOWN。
- `isError` 单独保留工具执行结果标志。错误响应同样可以在两侧一致。JSON-RPC 错误外壳不属于 CallToolResult。
- 超出 JavaScript 安全整数范围的数字标为 UNKNOWN。其他数字使用 JavaScript 数值语义，精确金额和长编号建议使用双方约定的字符串。
- 限制输入 1,048,576 个 UTF-16 代码单元，比较深度 32，输出最多 2,000 条路径。模块限制常见敏感标识和特殊字符键名的展示。字段名、层级及数组位置仍可能涉及内部业务信息，分享前请检查路径。

## 回放现有兼容性实验

[真实客户端实验](../compatibility/README.md) 在三轮里留下了 48 份合成服务原始响应。自动化测试读取每个 `cases[].sent`。其中 24 份统一 JSON 表示逐字段一致，另外 24 份使用独立自然语言文字，全部归入 INCONCLUSIVE。真实客户端传给模型的内容需要查看实验中的 `seen` 观察点，工具响应本身只能用于检查服务端两份表示。
