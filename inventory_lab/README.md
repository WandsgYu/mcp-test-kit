# 同一次库存查询，客户端拿到哪个数字？

[网页逐项对照](https://mcpservertest.com/consistency/) · [GitHub Actions](https://github.com/WandsgYu/mcp-test-kit/actions/runs/50702746077) · [75 次云端会话](hosted.jsonl) · [25 次本机复查](mac-local.jsonl)

合成库存是 860 吨。工具 get_inventory 在同一次成功响应里返回文本 JSON 和 structuredContent。分别把一份、两份改为 950。两份结果始终符合相同的整数和单位定义。每种组合使用新工作目录、新会话和一个本地 Streamable HTTP 地址，执行一次查询。

| 文本 / 结构化 | Codex app-server 与 Python SDK 保留 | Claude Code 发给脚本模型 | Pi 与 WorkBuddy Code CLI 发给脚本模型 |
| --- | --- | ---: | ---: |
| 原始 860 / 860 | 860 / 860 | 860 | 860 |
| 950 / 860 | 950 / 860 | 860 | 950 |
| 860 / 950 | 860 / 950 | 950 | 860 |
| 950 / 950 | 950 / 950 | 950 | 950 |
| 恢复 860 / 860 | 860 / 860 | 860 | 860 |

Windows x64、Ubuntu x64、macOS arm64 三组观察相同。安装版本为 Codex CLI 0.179.0、Python MCP 1.30.0、Claude Code 2.1.353、Pi 1.10.0、WorkBuddy Code CLI 2.191.3。另有本地 macOS 复查，Codex 本机版本为 0.179.0-alpha.5.1。三个脚本模型接口只发出预定的工具选择并接收结果，模型推理次数为零。每条记录注明观测位置，Codex 和 Python 记录的是接口返回的两个字段。

**发布建议**　从一次读取的同一对象生成文本与结构化结果。使用离线逐字段检查发现两边不一致，再用业务方提供的固定库存检查两边同时出错的情况。

## 核对记录

在仓库根目录运行。验证器严格复核本次已观察到的版本、工具调用顺序、数值和覆盖组合。未来版本有差异时请分别归档。

```sh
node inventory_lab/verify.mjs
node mcptest.mjs consistency consistency/example.json
```

在线工作流仅在项目公开仓库主分支手动触发。使用独立 GitHub 托管运行器、锁定的程序包和合成服务，不接收外部地址、客户参数或模型密钥。本机复跑要求 macOS，按 matrix/README.md 先准备五端依赖，然后运行 STOCK_REHEARSE=1 node inventory_lab/run.mjs。
