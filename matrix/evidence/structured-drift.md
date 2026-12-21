# 多客户端业务验收

通过 8/15 · 13 次工具调用 · 59 HTTP POST

同一份计划，按用例序号核对。客户端连接本地转发器，模型推理零次。

| 序号 | Codex CLI | Claude Code | Pi | WorkBuddy Code CLI | Python SDK |
|---:|---|---|---|---|---|
| 1 | 通过 | 通过 | 通过 | 通过 | 通过 |
| 2 | 服务返回 | 服务返回 | 服务返回 | 服务返回 | 服务返回 |
| 3 | 通过 | 通过 | 通过 | 工具不可见 | 未执行 |

| 客户端 | 版本 | 页数 | 工具调用 | 通过 | 状态 |
|---|---|---:|---:|---:|---|
| Codex CLI | 0.179.0-alpha.5.1 | 2/2 | 3 | 2 | 完成 |
| Claude Code | 2.1.353 | 2/2 | 3 | 2 | 完成 |
| Pi | 1.10.0 | 2/2 | 3 | 2 | 完成 |
| WorkBuddy Code CLI | 2.191.3 | 1/2 | 2 | 1 | 完成 |
| Python SDK | 1.30.0 | 2/2 | 2 | 1 | OUTPUT_SCHEMA |

## 逐项差异

编号从 1 开始，# 后为该用例内的判据序号。— 表示未记录该通道。

| 客户端 | 用例 | 结构化 | 文本 | 回传 | 结论 |
|---|---:|---|---|---|---|
| Codex CLI | 2 | ASSERTION #1 | OK | ASSERTION #1 | 服务返回 |
| Claude Code | 2 | ASSERTION #1 | OK | ASSERTION #1 | 服务返回 |
| Pi | 2 | ASSERTION #1 | OK | OK | 服务返回 |
| WorkBuddy Code CLI | 2 | ASSERTION #1 | OK | CLIENT_FORMAT | 服务返回 |
| WorkBuddy Code CLI | 3 | — | — | — | 工具不可见 |
| Python SDK | 2 | ASSERTION #1 | OK | OUTPUT_SCHEMA | 服务返回 |
| Python SDK | 3 | — | — | — | 未执行 |

结构化和文本两份返回的判据结论不同，先核对服务序列化。涉及用例 2

输出定义校验中止 · Python SDK · 用例 2

工具不可见时没有发出该项请求。先对照客户端实际读取页数与上游目录页数，再看工具名。

服务结果不符。按 case 和 server.failed 序号检查原计划的业务判据。

页数为客户端已读页数与上游总页数。每次调用之前重新核对上游完整目录。
