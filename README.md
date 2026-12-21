# MCP Server Test

[Run a connection test](https://mcpservertest.com/test/?en) · [客户端实测](https://mcpservertest.com/reports/) · [CLI reference](docs/cli.md)

Test an MCP server from your machine. Record the negotiated protocol, inspect tool schemas and compare two releases. The offline demo runs the same cases against a healthy, a faulty and a restored synthetic server. No account or API key required.

## Quick start

Use Node.js 22 or 24. The core CLI has no npm dependencies.

```sh
git clone https://github.com/WandsgYu/mcp-test-kit.git
cd mcp-test-kit
node mcptest.mjs doctor
node mcptest.mjs demo
```

## 测自己的服务

用下面的公开合成服务试跑，然后替换成有权测试的地址。连接检查和能力快照只做发现。业务调用使用明确授权的只读计划。

```sh
node mcptest.mjs connect https://mcpservertest.com/mcp
node mcptest.mjs inspect --out before https://mcpservertest.com/mcp
node mcptest.mjs inspect --out after https://mcpservertest.com/mcp
node mcptest.mjs diff before.json after.json --out release
```

凭证通过环境变量和 `--token-env` 传递。不要把端点、令牌、客户数据和私有快照放进公开 Issue。运行本地 stdio 程序前请审查启动命令。

## 工具只出现在第一页？

[本机分页适配器](page_bridge/README.md) · [Compare two client runs](https://mcpservertest.com/bridge/?en)

Run a reviewed plan in paged and single-page modes. Connect your installed client to the temporary local address and compare the two reports.

## 实验与证据

- [为自己的私有仓库配置五端复测](cross_ci/README.md) · [网页生成工作流](https://mcpservertest.com/ci/)
- [按数值、单位和业务用语核对终端回答](answer_review/README.md)

- [Ten client builds · 126 launch attempts](release_lab/README.md) · [十个版本对照](https://mcpservertest.com/reports/client-versions/)
- [Qwen Code search and approval](qwen_lab/README.md) · [从连接到库存回传](https://mcpservertest.com/reports/qwen-code/)
- [五端公网直连](pulse_ci/README.md) · [临时试连地址](https://mcpservertest.com/trace/)
- [包裹计费 · 80 组自然语言会话](parcel_lab/README.md)

- [业务断言与复测](universal/README.md) · [故障样本和修复任务](acceptance/examples/Fix.md)
- [Windows、macOS、Ubuntu 的 18 组类型处理记录](lab/results/README.md)
- [结构化结果与文本不一致时会丢失哪些字段](compatibility/README.md)
- [Pi 工具发现](pi/README.md) · [WorkBuddy Code CLI 连接](workbuddy/README.md)
- [匿名交接](onboarding/README.md) · [授权多客户端运行](service/README.md)

Claude Code compatibility fixtures use scripted Messages API responses. Codex app-server tests use direct calls. Model-assisted generation and Codex tasks are separate opt-in commands and can consume your subscription usage.

## Release checks

[Design an approved plan](design/README.md) from a snapshot, run it twice, then [compare reports in your browser](https://mcpservertest.com/retest/?en) or use the bundled samples locally.

```sh
node mcptest.mjs retest web/retest/faulty.json web/retest/restored.json --en --out recovery.md --json
```

[Pi business calls](pi_calls/README.md) · [WorkBuddy Code CLI discovery](workbuddy/ci/README.md)

[Scheduled runs](monitor/README.md) · [Trend reports](regression/README.md) · [Result channel comparison](channels/README.md) · [WorkBuddy pagination](workbuddy/calls/README.md)

[GitHub Action for approved plans](github_action/README.md) · [Anonymous catalog replay on macOS](client_lab/PAGES.md)

[Export offline HTML](docs/cli.md#share-an-offline-report) with `node mcptest.mjs render web/retest/faulty.json --en --anonymous --out report.html`. Add `--before web/retest/normal.json` to show regressions.

[Reproduce paged output validation with the TypeScript SDK](independent_eval/README.md) or [check saved results against all catalog pages](schema_guard/README.md). Each optional tool has its own locked dependencies.

[Review catalog design](catalog_review/README.md) without a model using `node mcptest.mjs review --demo --lang en`. For tool choice and argument evaluation, [connect a local model](selection/README.md) to a saved catalog. The evaluator records proposals and never executes them.

[Draft user questions locally](case_writer/README.md) · [Check tool and argument choices](selection/README.md)

[Pi and WorkBuddy Code CLI on your own Mac](raw_client/README.md) · Compare two recorded runs on any OS with Node 22+.

```sh
node mcptest.mjs client compare raw_client/evidence/normal.jsonl --lang en
```

The example exits with status 1. The third task was missing from the WorkBuddy model request.

[Reproduce the three-system paginated and single-page client regression](runner_ci/README.md)

## Five clients, one plan

[Inspect four runs](https://mcpservertest.com/matrix/?en) against synthetic inventory. With a number in structured output and a string in the JSON text, Pi and WorkBuddy Code CLI failed the return check. Python SDK rejected the opposite mismatch at output validation. The archive includes 20 macOS sessions and 55 tool calls.

```sh
node matrix/verify.mjs
node mcptest.mjs quality monitor/example/plan.json --lang en
```

Both commands work offline. The [plan review](case_quality/README.md) looks for incompatible expectations, repeated requests and missing cases before you spend calls. For a live run on a Mac with Node 24, follow the [client setup](matrix/README.md), then run the following command. No model credentials are needed. Exit 1 means the clients encountered a difference or an incomplete session. Open trial/matrix.json in the comparison page for details.

```sh
node mcptest.mjs matrix --demo --clients codex,claude,pi,workbuddy,sdk --out trial --en
```

## Check data across products

[Compare web, API and MCP data](https://mcpservertest.com/parity/?en) on your machine. The sample includes figures read from the rendered website, a JSON snapshot and five tool calls to the hosted synthetic copper market. The web quote is per kilogram, while the API and MCP quote per tonne.

```sh
node mcptest.mjs parity --map parity/live/map.json --web parity/live/web.json --api parity/live/api.json --mcp parity/live/mcp.json --en
```

Use `--auto` in place of `--map FILE` to compare identical paths. Align array order first. A [custom mapping](parity/README.md) supports decimal tolerances, unit factors and sample times.

## Hand over a client discrepancy

[Create a private comparison](client_pack/README.md) from a pair of local macOS runs. This command writes two equivalent files to a new folder. Inspect the whole Markdown file before sharing it. Version numbers, platform details, counts and per-case results remain visible. Keep the original plan and the two reports on your machine.

```sh
node mcptest.mjs share pack private-summary raw_client/evidence/normal.jsonl
node mcptest.mjs share review private-summary/case.md --json
```

## From failed checks to reviewed patches

Two independent Codex CLI sessions received the same original synthetic warehouse module. One used a private plan, JSON report and repair notes. The other received a [single Markdown handoff](repair_lab/evidence/brief.md) alongside the code. Both proposed patches passed 9 original cases and 20 held-out cases. [Review the experiment](repair_lab/README.md) and rerun all 87 tool calls locally without a model or account.

```sh
node repair_lab/verify.mjs
node mcptest.mjs repair --config repair_lab/evidence/plan.json --report repair_lab/evidence/before.json --examples --out Warehouse.md
```

Leave out `--examples` to omit argument and expectation values. Review the brief before giving it to a coding agent. Retest separately under the original authorization.
