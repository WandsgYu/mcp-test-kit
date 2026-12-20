# 同一个整数参数，两种调用结果

2026-12-21 · macOS arm64 · Node.js 24.24.0 · Python 3.12.16

测试服务只提供一个工具 `sum(a: integer, b: integer)`。先传入 `{"a":19,"b":23}`，六组测试都返回了文本 `42`。再把 19 加上引号，差异出现了。

| 调用入口 | 协商版本 | 传输 | 服务端收到的 a | 第二次结果 |
| --- | --- | --- | --- | --- |
| Claude Code 2.1.353 | 2025-11-25 | stdio | 数值 19 | 42 |
| Claude Code 2.1.353 | 2025-11-25 | Streamable HTTP | 数值 19 | 42 |
| Codex CLI 0.179.0-alpha.5.1 | 2025-06-18 | stdio | 字符串 "19" | isError |
| Codex CLI 0.179.0-alpha.5.1 | 2025-06-18 | Streamable HTTP | 字符串 "19" | isError |
| Python MCP SDK 1.30.0 | 2025-11-25 | stdio | 字符串 "19" | isError |
| Python MCP SDK 1.30.0 | 2025-11-25 | Streamable HTTP | 字符串 "19" | isError |

**如果你的工具处理订单号或带前导零的编码，请将字段定义为字符串。** 对于需要计算的整数，明确要求调用方传入 JSON 数值，在服务端校验类型。回归用例同时覆盖数值和数字字符串，检查服务端收到的实际类型。

## 测量方法

- Claude Code 使用真实 CLI 和本地 [Messages API 脚本](claude_mock.py)。脚本固定发出两条工具指令，随后读取 CLI 回传的两条工具结果。模型选工具的过程由脚本控制。
- Codex 启动真实 CLI 的 app-server，创建临时只读线程，直接调用 `mcpServerStatus/list` 和 `mcpServer/tool/call`。全程没有发起模型回合。
- Python SDK 的 `ClientSession` 直接执行工具发现和调用，作为协议对照组。
- [服务端](fixture.mjs) 在校验之前记录参数类型。核对[逐次记录](evidence.jsonl)里的 `events[].aType` 和 `string_input_isError` 即可定位转换发生于服务端之前。记录中的 `discovery_ms` 包含客户端启动或 SDK 导入与工具发现，HTTP 服务已提前启动。Claude Code 走脚本驱动流程，未单独计时。

## 复跑

在项目根目录执行。需要 Node.js、Python 3.11+ 和 uv。完整测试还需 PATH 中的 codex 和 claude 可执行文件。版本升级后，类型处理一旦变化，断言会直接指出差异。

```sh
uv run --no-project --python 3.12 --with mcp==1.30.0 python lab/run.py codex sdk claude
```

单独测试某个入口时，只保留对应名称。运行时使用临时主目录和本地随机端口，无需 API Key。每组成功后输出一行 JSON。

```sh
uv run --no-project --python 3.12 --with mcp==1.30.0 python lab/run.py sdk
python3 lab/run.py codex
python3 lab/run.py claude
```

将服务接入其他客户端时，stdio 命令为 `node lab/fixture.mjs stdio`。如需 HTTP，执行 `node lab/fixture.mjs http`，复制终端输出的回环地址，按 Ctrl+C 停止。
