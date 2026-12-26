# MCPServerTest

[中文官网](https://mcpservertest.com/) · [English](https://mcpservertest.com/index-en.html) · [Download v0.12.0](https://github.com/WandsgYu/mcp-test-kit/releases/tag/v0.12.0) · [CLI reference](docs/cli.md)

Check which tools an MCP server exposes, reproduce a failing call and compare two runs. Start with a local build service. The offline demo needs Node.js 22 or 24, with no npm install, accounts, API keys or model calls.

## Run the demo

```sh
git clone https://github.com/WandsgYu/mcp-test-kit.git
cd mcp-test-kit
node mcptest.mjs demo --out demo-01
```

The demo checks eight read-only tools across two pages. Expect 10/10, 5/10 and 10/10 as faults are introduced and removed. Five checks fail in the middle run. A sixth finding concerns the tool description. Read `demo-01/Fix.md` for the repair steps. Choose a new output directory when repeating the test.

## 本机自测

下载 ZIP 后解压，在包含 `mcptest.mjs` 的目录打开终端。以下命令使用自带的虚构构建服务，检查工具发现、生成目录快照并复跑 24 条固定计划。

```sh
node mcptest.mjs connect -- node acceptance/server.mjs
node mcptest.mjs inspect --out build-catalog -- node acceptance/server.mjs
node mcptest.mjs verify
```

示例服务提供平均构建耗时、排队数、完成数、提交数、历史查询等工具。查看[测试用例](acceptance/cases.json)、[报告示例](acceptance/examples/report.md)及[修复清单](acceptance/examples/Fix.md)。

## Check your own server

Replace the reserved example URL with an endpoint you have permission to test. Discovery does not invoke business tools. Review stdio commands before executing them. Use `--token-env` for credentials and keep tokens, private URLs and customer results out of issues and commits.

```sh
node mcptest.mjs connect https://example.com/mcp
node mcptest.mjs inspect --out before https://example.com/mcp
node mcptest.mjs inspect --out after https://example.com/mcp
node mcptest.mjs diff before.json after.json --out comparison
```

- [Review a test plan](design/README.md) · [Run authorized checks](universal/README.md)
- [Tool discovery](engine/README.md) · [Validate outputs](schema_guard/README.md)
- [Test pagination](page_bridge/README.md) · [Compare values](parity/README.md)
- [CI action](github_action/README.md) · [委托测试与报告样本](https://mcpservertest.com/report.html)

The CLI demo uses fixed calls. It cannot establish that a given client or model will complete a task. Historical experiments apply only to the versions and inputs used at the time.
