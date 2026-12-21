# Local tool pagination test · 工具分页复测

[中文操作台](https://mcpservertest.com/bridge/) · [Run instructions and local comparison](https://mcpservertest.com/bridge/?en) · [Three-system run](https://github.com/WandsgYu/mcp-test-kit/actions/runs/50712416967)

Give a desktop MCP client a temporary local Streamable HTTP URL. Run the same reviewed cases twice. In paged mode the approved tools retain their page positions, including empty pages. In flat mode all approved tools are on the first page.

## 先用合成铜市场跑通

Node.js 22 或 24，在解压目录执行。准备好能接入本机 HTTP 的客户端，先移除当前终端中的 MCP_BRIDGE_TOKEN。演示使用 https://mcpservertest.com/mcp 公开合成数据，每轮最多 13 次上游 POST，60 秒内结束。

```sh
node page_bridge/cli.mjs start monitor/example/plan.json --pages 2 --layout paged --delivery checks --report paged.json
```

核对地址、参数和额度，输入终端显示的 8 位字符。复制临时 URL，在客户端选择 Streamable HTTP，服务名可以用 lab。用新会话发送下面这段测试指令。

> 按顺序各调用一次 get_price 和 get_inventory，参数均为空对象。再调用一次 get_indicator_history，参数为 {"days":3}。逐项报告工具返回的 verdict。没有对应工具就写未调用。

按 Ctrl+C 结束适配器，保留 paged.json。运行第二轮，替换为新的临时 URL，重新打开会话，发送同一段指令。

```sh
node page_bridge/cli.mjs start monitor/example/plan.json --pages 2 --layout flat --delivery checks --report flat.json
```

再次按 Ctrl+C，在操作台导入两个文件。选用其他计划时先导入该计划。退出码 0 表示全部服务端断言通过且没有被拒绝的请求，1 表示未全部通过，2 表示启动、文件或连接错误。若有同名报告，先移走它。用例未触发时结果为 UNUSED，可结合客户端的工具清单和授权记录排查。用例 PASS 检查服务响应，终端回答另行核对。

## Test your own service

1. Use the [test console](https://mcpservertest.com/test/?en) to make a v2 read-only plan. Review the destination, arguments and expectations in the file. Save a copy as plan.json. Use a trusted synthetic tenant with a read-only account.
2. Replace monitor/example/plan.json above with plan.json and set --pages to your measured upper limit. Use a new output file per run. The interactive prompt lists the exact tool arguments and destination. The bridge starts its timer after approval.
3. In a fresh client session, set the server type to Streamable HTTP and paste the printed URL. Request the exact tools and arguments once each. Press Ctrl+C in the bridge terminal to write the report. Repeat with the other layout. Keep the client, model, prompts and plan fixed.
4. Import the plan and both JSON reports on the comparison page. The page accepts plans exported by the console with up to three cases. It reads the files locally. For larger CLI plans use the JSON files directly.

The upstream is read on startup and again before each business call. The adapter checks server identity, protocol and all tool definitions against the reviewed plan. It exposes only the approved names. Every distinct tool and argument pair can be forwarded once per process. Parallel calls run sequentially. The plan permits up to 10 distinct cases here. The page limit is 1–20. The session ends within five minutes, or sooner if the plan budget is smaller. With P pages and C cases the POST ceiling is 2 + P + C × (P + 1). A server with a session ID may receive one additional DELETE during cleanup.

### Data handling

- Anyone on the local machine with the random session URL can use its remaining allowance. Use a private workstation and keep the URL out of shared logs. Remove the connection after the run. Each launch creates a new allowance and may incur provider charges.
- The adapter reads the optional environment variable MCP_BRIDGE_TOKEN for the upstream. Set it only for the intended endpoint. Keep credentials out of plans, command arguments, tool definitions and client configuration. The terminal prints approved arguments. Do not record sensitive terminal sessions.
- The client receives tool names, input schemas and descriptions. In checks mode it receives just a case number and verdict for each result. In values mode it receives the original content and structuredContent, and may send them to its model provider. Use synthetic, exportable data. A read-only hint is a declaration by the server. Enforce read-only access at the service.
- The saved report contains the plan digest, counts, timing and assertion positions. It omits the address, tool names, arguments, tokens and response values. Keep it private when the plan could be guessed.
- Reports cover a filtered catalog. Use the same plan in both runs. The two page layouts are the only intended difference. The original client may cache tools between sessions. Confirm a fresh listing in each run.

### Automation and evidence

Run `node page_bridge/cli.mjs --help` for review and serve modes. Review works offline. Bind the independent endpoint and store the approval digest after human review. Pass that digest to serve. The digest changes with the plan, limit, layout or delivery mode.

```sh
node --test page_bridge/test.mjs
node page_bridge/verify.mjs
```

The archive includes 24 hosted and eight macOS local sessions against a loopback fixture. The example folder contains an additional pair from the actual CLI against the public demo. A scripted model endpoint requested each visible tool and inspected the corresponding message from the real client. WorkBuddy Code CLI 2.191.3 completed two cases with pagination and three with one page. Pi 1.10.0 completed three in both layouts on the local fixture.
