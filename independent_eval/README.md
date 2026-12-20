# 同一个库存响应，翻页前被拒绝，翻页后被接受

在 [MCP 官方 TypeScript SDK](https://www.npmjs.com/package/@modelcontextprotocol/sdk/v/1.32.3) 的 Node.js 客户端里，先读取第一页工具，调用 `get_inventory`。合成服务故意将库存数字变成字符串，客户端抛出 -32602。接着读取第二页再调用，客户端直接返回了同样的字符串。重读第一页，又抛出 -32602。

在 macOS arm64、Node.js 24.24.0、`@modelcontextprotocol/sdk` 1.32.3 下，stdio 和 Streamable HTTP 两条路径各做了三轮，每轮都观察到这个顺序。每次调用的业务参数均为 `{}`，传输层看到的三个结构化对象由测试逐一比较。对照组使用正常服务，三个位置都返回了符合 Schema 的数字。

| 最近一次 listTools 读取的页面 | 正常响应 | 故障响应 | 另存全部页面的校验结果 |
| --- | --- | --- | --- |
| 第一页，含库存工具 | 返回数字 | 客户端拒绝 | 故障响应类型不符 |
| 第二页，不含库存工具 | 返回数字 | 客户端返回字符串 | 故障响应类型不符 |
| 重读第一页 | 返回数字 | 客户端拒绝 | 故障响应类型不符 |

**接入建议**　每次刷新工具目录时收齐所有分页，用工具名建立完整的输出校验表。对读数、日期范围和计量单位另写业务断言。升级 SDK 后用同一顺序复测。

## 证据与解释

[第一轮](example/round-1.json) · [第二轮](example/round-2.json) · [第三轮](example/round-3.json)

- 每轮由官方 `Client` 建立四个会话，覆盖两个传输和正常、故障两种模式。每会话读取 4 + 4 个工具，另重读一次第一页作为对照。11 次工具调用包括三项网页样本、库存前后两次对照、两次发运调用和四个日期边界。三轮合计 132 次调用。
- `runs[].calls[]` 的 `phase` 依次定位 `after_page_1`、`C02`、`after_page_1_again`。透明 Transport 适配器先保存服务端响应，再将同一条消息交给 SDK。判定同时保留 `sdkCode` 和 `serverCode`，区分客户端校验拒绝与服务端明确返回的 JSON-RPC 错误。
- 独立校验使用 SDK 公开导出的 `AjvJsonSchemaValidator`，保存两页共八个 Schema。该对照复用了同一验证库，隔离的是目录收集方式。安装后的 `node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js` 中，`listTools` 将当前页传给 `cacheToolMetadata`，后者先清空校验器映射。实验只调用公开接口，未修改 SDK 或读写其内部缓存。结论限定在锁定版本和本次调用顺序。
- 三轮共执行 18 项正常样本断言，全部通过。故障模式的三项分别捕获错误单位、库存类型和历史条数。错误单位与短数组仍能通过声明的输出 Schema，业务断言能识别差异。
- 近 1 日、7 日为合法边界。0 日和 8 日均由合成服务返回 -32602。故障发运工具设置 `isError: true` 且不返回结构化对象，两个读取位置均收到工具错误标志。
- 官方 Client 默认协商 2025-11-25，发送没有 id 和 params 的 `notifications/initialized`。HTTP 通知响应为 202，独立 GET 流请求收到 405 后，后续 POST 仍可工作。
- `previousHandshakes` 使用 SDK 的公开 Transport 和消息 Schema 手工构造旧版初始化请求，与默认 Client 记录分开。每轮比较两种传输、两个版本、通知省略 params 和显式空对象，共 8 组，三轮共 24 组。请求 2025-06-18 得到同版本，请求 2025-03-26 得到服务端提出的 2025-11-25。脚本接受协商结果后执行通知、ping 和第一页读取，未观察到多余 JSON-RPC 响应。后者记录的是版本协商，不能作为旧客户端原生兼容性结论。

## 本机复现

从仓库根目录执行。此实验单独锁定依赖，主 CLI 保持零依赖。

```sh
cd independent_eval
npm ci --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org
node --test test.mjs
node run.mjs
```

安装阶段需要 npm 公共注册表。测试只启动仓库内的 [合成铜市场](../acceptance/server.mjs)，根据 [网页样本](../monitor/example/plan.json) 取三个固定工具、参数和断言，忽略样本中的公网地址。HTTP 使用新建子进程的 127.0.0.1 随机端口，仅允许访问这个地址，禁止重定向。启动器不接收客户地址、命令或凭证。

`node --test test.mjs` 会实跑一轮并检查三份归档。每次 `node run.mjs` 创建新的 `runs/<UUID>/`，按轮保存 JSON。除调用耗时和运行元数据外，对照三轮结果是否一致。升级依赖时，若行为改变，程序会在写入当轮记录后停止。请对比实际变化再更新预期。

## Three-system reproduction

[GitHub Actions 50688983310](https://github.com/WandsgYu/mcp-test-kit/actions/runs/50688983310) ran commit b5557d2 on Node 24.24.0. Each runner executed three rounds over stdio and Streamable HTTP. All 18 faulty sequences produced the same reject → return → reject pattern. The workflows exercised 396 tool calls across normal and fault modes, plus 72 legacy handshake cases.

[Windows x64](ci/windows/) · [macOS arm64](ci/macos/) · [Ubuntu x64](ci/ubuntu/)

Run `node independent_eval/ci/verify.mjs` at the repository root to check the archived results, plan and fixture hashes. This check needs no packages or network.
