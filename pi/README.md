# Pi 1.10.0 工具发现

用 Pi 原生 CLI 执行 `mcp add` 和 `mcp list --json`，对照 [测试服务](../lab/fixture.mjs) 记录的每条协议消息。每种传输都从空的临时配置开始，退出时清理。HTTP 仅监听回环地址，测试全程无需模型或账号。

在仓库根目录使用 Node.js 24 和 npm 执行以下命令。

```sh
npm ci --prefix pi --ignore-scripts --no-audit --no-fund
node pi/check.mjs
```

每通过一项，标准输出增加一行 JSON。预期为 stdio 和 http 各一行，均报告 `result: discovered`、`tools: ["sum"]` 和协议版本 2025-11-25。断言要求夹具依次收到 initialize、notifications/initialized 和 tools/list。测试范围到工具发现为止。任一传输失败则进程退出码为 1，另一项仍照常执行。

公开仓库在 Actions 中手动运行 **Pi native discovery**，分别使用 Windows、macOS 和 Ubuntu 标准托管环境。每台机器保存一份 discovery.jsonl，保留七天。比较结果时先核对 fixtureSha256、Node 和客户端版本。
