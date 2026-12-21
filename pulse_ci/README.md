# 公网试连记录

[自己试一次](https://mcpservertest.com/trace/) · [GitHub Actions 50706231412](https://github.com/WandsgYu/mcp-test-kit/actions/runs/50706231412) · [30 条记录](archive/50706231412.jsonl)

2026-12-21，五个客户端分别从 Windows、macOS 和 Ubuntu 直接连接新加坡的临时 HTTPS MCP。每组合先用双页，再用单页。每次新建一个地址，读取该会话的六位数字，按完整 JSON 值核对后删除会话，并检查读取和调用地址均已失效。测试程序在客户端外独立获得预期值。

| 客户端 | 双页取码 | 单页取码 |
| --- | --- | --- |
| Codex CLI 0.179.0 | 3/3 | 3/3 |
| Claude Code CLI 2.1.353 | 3/3 | 3/3 |
| Python SDK 1.30.0 | 3/3 | 3/3 |
| Pi 1.10.0 | 3/3 | 3/3 |
| WorkBuddy Code CLI 2.191.3 | 0/3 | 3/3 |

WorkBuddy Code CLI 在三套系统中均停在 tools/list 第一页。切到单页后，三个客户端实例都发起了 read_probe_code，返回码一致。Codex 的 initialize 携带 2025-06-18，其余四个客户端携带 2025-11-25。

Codex 使用 app-server，Python SDK 使用原生会话，Claude Code、Pi 和 WorkBuddy Code CLI 使用脚本控制模型响应。脚本只能选择该客户端实际列出的工具。测试范围涵盖工具发现、调用、返回和清理。自然语言选工具另见[回答实验](../agent_trial/README.md)。

From the repository root, run `node pulse_ci/verify.mjs` to verify the archived traces offline. The hosted workflow checks that each client reproduced its recorded behavior, including three first-page stops. The paged directory yielded 12 matching codes in 15 sessions. The single-page directory yielded 15 in 15. No model subscription is used.
