# 在自己的私有仓库复测五端

[网页生成工作流](https://mcpservertest.com/ci/) · [公网演练 50707930338](https://github.com/WandsgYu/mcp-test-kit/actions/runs/50707930338) · [15 条记录](50707930338.jsonl)

Windows、macOS、Ubuntu，每组在 GitHub 托管机上独立安装固定的真实客户端。Codex CLI 0.179.0 用 app-server，Python SDK 1.30.0 直接调用。Claude Code 2.1.353、Pi 1.10.0 和 WorkBuddy Code CLI 2.191.3 使用脚本返回固定模型指令，零模型推理。每个客户端连接运行器上的临时转发程序，转发程序连接经审核的 HTTPS 服务。要查看直连时的协议和目录，请看[临时连通性实验](../pulse_ci/README.md)。

用三项合成行情任务实跑 15 个组合，42 项通过，3 项不可见。WorkBuddy 在三套系统都没有读第二页，未调用第三项历史查询。共 42 次调用、186 次上游 POST。公开工作流只复现这一套已知行为。私有工作流遇到不可见、断言失败、会话中止、清理异常或双通道判据不同，任务会失败。可以用 `node cross_ci/verify.mjs` 核对归档。

## 从网页到 GitHub

1. 从[连接测试](https://mcpservertest.com/test/)导出 v2 计划，1–3 项只读业务，确认实际页数。仅用于自己维护、有权交给 GitHub 和客户端运行的公开合成数据。端点为标准 HTTPS，443 端口，免登录。不得包含令牌、真实客户资料或内网地址。
2. 用网页或下方命令生成工作流。计划、地址和摘要分别设置。生成的工作流只含系统、客户端、用例数、页数、固定安装步骤与代码提交引用。压缩前计划不超过 24000 字节。
3. 在私有仓库设置名为 mcp-readonly 的 Environment，限制受保护默认分支并要求审批。若仓库不支持所需保护，请使用[本机执行](../matrix/README.md)。分别设置 Secret MCP_APPROVED_PLAN 作为完整 JSON、Secret MCP_APPROVED_ENDPOINT 作为独立核对的地址、Variable MCP_APPROVED_PLAN_HASH 作为独立核对的摘要。
4. 审查 YAML 后放入默认分支 .github/workflows/。手动触发 MCP client acceptance。检查本次提交、测试计划和运行时间费用。运行器最多同时启动两项任务，单项预算 60 秒，含安装步骤的作业超时为 10 分钟。需要复测时重新手动发起，重跑同一 ID 会被拒绝。
5. 查看各任务的 Step Summary。客户端任务的 cross-result.json 含任务编号、计划摘要、版本、平台、计数、耗时和按用例顺序给出的结论。最后多运行一个 Ubuntu 任务下载同批记录，汇总成 acceptance-report 内的中英两份 Markdown 与一份 JSON。汇总任务不读取环境密钥。工件保留一天。修改计划或目录后重新审核地址、摘要、额度和文件。

```sh
node cross_ci/generate.mjs --plan monitor/example/plan.json --pages 2 \
  --os windows,macos,ubuntu --clients codex,claude,pi,workbuddy,sdk --out mcp-client.yml
```

每组 K 题、P 页，最多 K 次调用、2 + P + K × (1 + P) 次上游 POST。清理可能增加一次 DELETE。实际计划由 GitHub 环境提供，页数来自工作流。用例数与工作流配置不同会停止，额度按 GitHub 中批准的计划和配置页数计算，计划内容改变时务必重新生成。每次工具调用前重新读取完整目录，核对服务身份、定义和明确的只读标记。

## Read the job summary

Use [the English configurator](https://mcpservertest.com/ci/?en). This is a manual private-repository workflow for authorized, public, synthetic data. It needs no account on the target service. GitHub runner minutes may cost money. Use the local matrix for private endpoints.

- PASS covers both the server result and the actual client return.
- HIDDEN indicates a tool missing from the first request to the scripted model.
- SERVER and CLIENT identify which side failed the check. CHANNEL means the structured and text verdicts differed.
- BLOCKED and INTERRUPTED require inspection of the session stage. A new dispatch spends a new budget.

## 一份完整交付样本

[第二次公网复测](https://github.com/WandsgYu/mcp-test-kit/actions/runs/50709915878)额外执行一个汇总任务。[中文](archive/acceptance.zh.md) · [English](archive/acceptance.md) · [JSON](archive/acceptance.json)。汇总程序按运行编号和批准计划匹配每一项，缺少记录标为 MISSING。两轮使用同一份合成样本，分别归档。汇总以第二轮实际运行的结果为准。
