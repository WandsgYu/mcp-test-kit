# 本地 MCP 业务验收

用一份 JSON 固定授权范围、测试输入和标准答案。运行器只连接计划指定的 Streamable HTTP 服务，按原顺序每案调用一次。支持 Node.js 22 及以上版本，复用仓库的 `engine/` 模块，无第三方依赖。以下命令从项目根目录执行。

## 一键跑通

```sh
node universal/demo.mjs
node --test universal/runner.test.mjs
```

演示使用演示构建，自动选择空闲回环端口并依次启动正常、故障、恢复三个服务进程。每轮使用同一计划和地址。查看 `universal/runs/<批次>/faulty/Fix.md` 可定位耗时单位、排队数类型、工具异常、超时和历史数据缺失。恢复轮以故障轮为基线。

## 接入自己的服务

1. 确认测试租户、地址和只读权限。用 `node engine/cli.mjs inspect --out queued https://example.org/mcp` 读取工具目录，核对输入、输出和实际业务行为。
2. 在私有目录准备计划，参考 [build.json](build.json)。亲自确认所列工具和参数只会读取数据后，将 `authorizeReadOnly` 设为 `true`。运行器拒绝常见写入动词、服务显式声明可写或具有破坏性的工具。工具名称与注解无法证明服务的实际行为，应使用权限受限的测试凭证。
3. 使用短期凭证运行。公开服务省略 `--token-env MCP_TOKEN`。保留原计划，更新服务后按相同授权范围复测。

```sh
node universal/run.mjs private/plan.json --token-env MCP_TOKEN --out first
node universal/run.mjs private/plan.json --token-env MCP_TOKEN --out second --baseline first/report.json
```

输出目录必须尚未创建。省略 `--out` 时使用 `universal/runs/<UUID>`，该目录已加入 Git 忽略清单。示例中的其他路径由使用者自行管理。建议将客户计划和结果放在仓库外。命令行凭证参数只接受环境变量名。

## 执行前目录检查

手写 version 1 计划保留原有运行方式。使用 [离线用例设计器](../design/README.md) 编译的 version 2 计划必须携带完整 binding。首次初始化和每次超时重连后，运行器读取全部工具页，在业务调用前核对批准的目录指纹。协议、服务名或版本、工具集合或脱敏定义变化时停止执行。

检查记录保存在 report.json 的 preflight 数组和 events.jsonl 对应的最后一页 tools/list 事件。每次检查记录工具数量、预期摘要、实测摘要和判定码。出现变更时重新采集快照，复核授权和业务断言后再编译。首次预检失败的调用数为零，重连失败时保留已执行的历史记录。预检无法发现被脱敏移除的差异和同一会话内随后发生的变化。

## 计划格式

```json
{
  "version": 1,
  "endpoint": "https://example.org/mcp",
  "authorizeReadOnly": true,
  "allowedTools": ["get_duration"],
  "timeoutMs": 5000,
  "budgetMs": 30000,
  "cases": [
    {
      "id": "build",
      "tool": "get_duration",
      "args": {"symbol": "CU"},
      "expect": [
        {"path": "unit", "equals": "毫秒"},
        {"path": "value", "min": 50000, "max": 90000},
        {"path": "durations", "length": 7},
        {"path": "durations.0.date", "type": "string"},
        {"path": "durations.*.value", "min": 1}
      ]
    }
  ]
}
```

| 字段 | 执行规则 |
| --- | --- |
| endpoint | HTTPS，或 localhost、127.0.0.1、[::1] 上的 HTTP。拒绝用户名、密码、查询串、片段和重定向 |
| allowedTools | 1 至 30 个精确工具名。只会调用 cases 里指定的工具 |
| timeoutMs | 每个请求 50 至 120000 毫秒。超时后关闭会话，下一案重新初始化，不重试同一案 |
| budgetMs | 从首次请求起的总预算，至少等于单步时限，最高 1800000 毫秒。会话清理可能额外使用 1 秒 |
| cases | 1 至 30 案。每案包含唯一 id、tool、对象 args，以及以下三种预期中的一种 |
| expect | 1 至 30 条断言，全部满足才通过。每条支持多个同时生效的判据 |
| rpcError | 预期的 JSON-RPC 整数错误码，例如 -32602。正常返回会判失败 |
| toolError | 设为 true 时要求返回合法内容并显式包含 isError=true |

优先读取 `structuredContent`。缺少该字段时读取唯一的文本块，可解析为 JSON 时按 JSON 比较，否则保留字符串。根节点用 `$`，子字段用点分隔，数组下标从 0 开始。`*` 要求非空数组中的所有元素满足后续断言。缺失路径直接失败。含点的字段名无法用此语法表示。

- `equals` 进行严格的 JSON 深度比较，数字和数字字符串不同。
- `min`、`max` 为含边界的数字区间。`length` 匹配数组长度。`contains` 区分大小写，匹配字符串片段。
- `type` 支持 string、number、integer、boolean、null、object、array。

## 证据和复测

`report.json` 保存每案判定、断言序号、字段路径、观察类型、数组长度、请求耗时、定义摘要和计划摘要。`events.jsonl` 按顺序记录方法、请求 ID、时间、耗时与状态。`report.md` 适合复盘。`Fix.md` 指向失败断言及对应步骤，交给有权查看原计划的代码助手即可定位预期。

报告不会记录地址、凭证、工具描述、入参、预期业务值、原始返回和服务错误文本。用例 ID、工具名和字段路径会写入报告，请避开客户名称、密钥和业务数据。摘要用于核对版本，请按内部资料保护。报告只写入本机，测试输入发送到指定 MCP 服务。

仅接受同一份计划的完整基线，含端点、工具、参数、阈值和时限。环境变量中的凭证独立于计划。REGRESSION 表示通过转失败，RECOVERED 表示失败转通过，定义摘要变化独立展示。BLOCKED 和 ERROR 使本轮无法作为后续基线。耗时差为单次观测。

退出码 0 表示全部通过，1 表示至少一案失败、受阻或异常，2 表示计划、基线、参数或证据写入问题。
