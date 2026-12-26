# MCP 多客户端代测

在有权访问目标服务的机器上运行。只需提供 Streamable HTTP 地址即可查看工具发现结果。要检查业务数据，增加只读用例集和显式授权开关。

## 运行环境

使用 Python 3.12 或 3.13。选择 SDK 时安装 `python -m pip install mcp==1.30.0`。选择 CLI 时将对应的原生可执行文件放入 PATH。只跑 CLI 时 Python 脚本仅依赖标准库。以下命令在仓库根目录执行。

| 入口 | 驱动方式 | 本地实测版本 |
| --- | --- | --- |
| codex | app-server 的工具清单和直接调用接口 | 0.179.0-alpha.5.1 |
| sdk | Python MCP ClientSession | 1.30.0 |
| claude | Claude Code CLI，使用本机脚本按用例顺序发送工具指令 | 2.1.353 |

工具选择与参数由用例指定。无需模型密钥。每轮客户端使用临时主目录，CLI 启动和发现时间计入总耗时。

## 先跑一个样本

演示需要 Node.js 22+。脚本启动仓库中的演示构建服务，退出时关闭服务，自动忽略已有 MCP_TOKEN。

```sh
python service/demo.py --clients codex sdk claude --out discovery-01
python service/demo.py --clients codex sdk claude --out checks-01 \
  --suite service/build.json --authorize-read-only
```

macOS arm64 实测，[第一轮](evidence/discovery/report.md)每个入口读取两页、共八个工具，工具调用数为零。[第二轮](evidence/readonly/report.md)逐项核对耗时、排队数、完成数、提交数、搜索结果、单位、队列净增和历史耗时格。三条链路共通过 24 个用例。

## 测自己的服务

默认入口为 Codex 和 Python SDK。按实际安装情况选择一个或多个入口。下例从终端静默读取临时 Bearer 令牌，用后清除。公开测试端点可跳过令牌步骤。请使用独立测试租户和仅有读取权限的短期凭证。

```sh
# Bash
read -rs -p 'MCP token: ' MCP_TOKEN
export MCP_TOKEN
python service/check.py https://example.com/mcp --clients sdk --out discovery-02
unset MCP_TOKEN
```

先查看 report.md 和 report.json。确认接口是只读操作并获得授权后，编写本地用例文件。每次调用必须给出参数对象和至少一条预期。保持用例、业务参数和测试地址私密。

```json
[
  {"tool":"get_indicator_history","args":{"days":3},"equals":{"durations.length":3,"unit":"毫秒"}},
  {"tool":"get_duration","args":{},"contains":"构建平均耗时"}
]
```

`equals` 按点号逐层读取 structuredContent。缺少结构化内容时读取首个文本块中的 JSON。数组可写数字下标或 length。比较区分 JSON 字符串、布尔值和数字。`contains` 要求至少一个文本块包含给定文字。每组最多 20 条，三个入口会分别执行同一组。

```sh
python service/check.py https://example.com/mcp --clients codex sdk claude \
  --out release-01 --suite local-cases.json --authorize-read-only
```

复跑时保留原用例，将输出目录改为 release-02。报告按用例顺序从 1 编号，不包含工具名称、地址、令牌、会话 ID、请求参数或业务返回值。JSON 保留 RPC 方法、HTTP 状态、版本和每条断言的结果。保管原用例，以便通过编号定位故障。

## 执行边界

- 供运营人员在隔离机器上使用，目标服务和用例由操作员审核。请勿将此工具直接开放成接收任意网址的公网转发接口。
- 默认只允许初始化、发现、心跳和会话清理。调用时要求工具声明 readOnlyHint 为 true，且 destructiveHint 不为 true。转发器核对每个工具的顺序、名称和完整参数。服务端声明可能有误，授权范围仍由测试凭证和测试租户控制。
- 客户端只连接随机回环地址。转发器在向目标发送请求时加入环境变量 MCP_TOKEN。参数中禁止 URL 账号、查询串和片段。远程端点要求 HTTPS，本地 HTTP 限 127.0.0.1 或 [::1]，不跟随重定向。
- 支持单次 POST 的 JSON 与 SSE 应答，单条上限 4 MiB。持续 GET 事件流、双向交互、OAuth 登录跳转和批量 RPC 超出此模式。每个客户端的检测时间上限为 120 秒。
- 退出码 0 表示全部通过，1 表示存在失败，2 表示使用方式或输入有误。遇到 blocked_request 时检查工具注解和实际参数。incomplete_discovery 表示客户端可见的工具与已返回的清单不一致，或还有下一页。case_failed 对应断言或工具错误。client_failed 时优先检查客户端版本、授权和报告里的 HTTP 状态。

## 本地回归测试

```sh
python service/test_service.py
```

测试覆盖只读权限、参数变更拦截、SSE、断言类型、缺失显式授权、令牌转发和报告脱敏。
