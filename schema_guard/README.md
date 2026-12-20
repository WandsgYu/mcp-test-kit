# Schema Guard · 按完整目录核对 MCP 输出

适合复核已经保存的合成工具响应，尤其是[读取第二页后再调用第一页工具](../independent_eval/README.md)的情况。先收齐并编译所有页面的输出契约，再按工具名核对每次响应。整个检查过程只读本地文件。

## 快速复现

Node.js 22 及以上。此目录单独锁定 Ajv 8.20.0 和 ajv-formats 3.0.1。首次安装从公开 npm 注册表取依赖。安装完成后可离线运行。

```sh
cd schema_guard
npm ci --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org
node --test test.mjs
node cli.mjs --demo
```

演示故意提供 3 项异常，预期最后一条命令退出 1。查看[两页目录](demo/pages.json)、[五次合成响应](demo/calls.json)、[Markdown 概览](demo/results/report.md)或[JSON 证据](demo/results/report.json)。工具 1 的库存值本应为数字，第三次调用却返回字符串。工具 2 的嵌套数组也有类型错误。第五次调用明确返回工具执行错误。

自动化测试还会在本机分别启动正常和故障模式的合成铜市场 stdio 服务。两页 8 个工具全部读完后，正常模式的三次调用都通过。故障库存类型被识别，发运工具错误另列，历史价格少一天仍符合它声明的数组结构。业务条数需用 [业务断言](../universal/README.md) 另行核对。

## 输入与输出

批量检查保存的原始工具页。输出目录应为新目录。

```sh
node cli.mjs --catalog demo/pages.json --calls demo/calls.json --out runs-01
```

单次检查可以配合 `engine/cli.mjs inspect` 保存的快照。下例中 `result.json` 是一个 CallToolResult 对象，也可以是包含该结果的 JSON-RPC 2.0 响应。

```sh
node cli.mjs --catalog snapshot.json --tool get_inventory --result result.json --json
```

- 目录支持单页 `tools/list` 结果、按顺序保存的原始结果数组、JSON-RPC 响应数组和成功的 `mcp-inspect/1` 快照。原始多页输入要求每个非末页均有唯一 nextCursor，末页不带 nextCursor。未包含请求记录时无法确认中间页面是否漏存。
- 批量调用格式为 `[{"tool":"get_inventory","result":{"content":[],"structuredContent":{"value":860}}}]`。工具名限 1 至 128 个英文字母、数字、点、下划线或连字符。命令行传入的名称可能留在本机终端历史，敏感名称请用批量文件。
- 默认在标准输出打印 Markdown，`--json` 切换为机器结果，`--out` 额外生成两种格式。工具、页和调用按文件顺序从 1 编号。类型错误等只保留受控关键字及路径层数。报告不带名称、路径、游标、凭证、URL、业务数据、验证器原始错误或 Schema 内容。
- 退出 0 表示所给调用全部通过，1 表示存在执行或结构错误，2 表示输入、资源或写入失败，3 表示未见明确失败但有调用缺少判定条件。未调用工具只记录契约编译状态。
- `TOOL_ERROR` 和 `RPC_ERROR` 单列，跳过成功响应校验。未声明输出契约、未知工具或无法编译的契约进入 INCONCLUSIVE。声明契约但成功响应缺少 structuredContent 时判失败。输入快照可能已脱敏，精确检查请保留原始契约。

## 范围与限制

只处理自己维护、经过人工审查的可信本地文件。勿把来源不明的 Schema、客户文件或不受信任的正则表达式直接交给此工具。验证器会编译 Schema，独立子进程仅用于限制时间和内存，不能替代权限隔离。

- 默认使用 JSON Schema 2020-12，按显式 `$schema` 支持 2019-09 和 draft-07。覆盖常用类型、嵌套数组、枚举、日期格式、组合条件和文档内引用。根 Schema 要求 `type: "object"`。不加载外部引用，不运行异步校验，不填充默认值、不自动转换类型。
- 目录和调用文件各限 2 MiB。仅接受普通文件，最多 100 页、256 个工具、200 次调用。每个文件最多 100,000 个节点、48 层深度，拒绝重复对象键与超过 JavaScript 安全整数范围的数字。
- 子进程最长 10 秒，V8 老生代 96 MiB，堆栈 1 MiB，标准输出上限 1 MiB。老生代上限仅限制 V8 堆的一部分。超出资源限制时请减小样本并重新检查。
