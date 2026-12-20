# 给发布窗口安排有限次复测

从[测试台](https://mcpservertest.com/test/)连接服务，选择明确只读的工具，填写参数与预期，授权后保存计划。下面示例针对本站合成铜市场，调用价格、库存和历史价格，使用的[计划](example/plan.json)直接从浏览器导出。

```sh
node mcptest.mjs monitor --config monitor/example/plan.json --out observations --count 3 --interval 300 --max-calls 9
node mcptest.mjs trend --out review observations/run-001.json observations/run-002.json observations/run-003.json
```

第一轮立即开始，之后按启动时间每 300 秒运行一轮。输出目录必须是新目录。每轮发出初始化、通知、目录请求和至多三个计划内的工具调用。--max-calls 限制工具调用总数，握手和目录请求单独记录在每轮 steps 里。数字上限为 288 轮、864 次工具调用。间隔为 60 到 86400 秒，并须覆盖整轮预算。

运行器只在开始时加载一次版本 2 计划。服务身份、协议、工具列表或定义发生变化时，停止后续轮次。遇到 401、403 或 429 时停止。连续三轮执行不完整也停止。睡眠期间错过的整轮记作 MISSED。按 Ctrl+C 可提前结束，先前写好的报告仍可用。没有后台常驻服务，不安装系统计划任务。

需要 Bearer 凭证时，在受控环境提供短期测试变量，并增加 `--token-env MCP_TOKEN --allow-endpoint https://example.org/mcp`。请独立核对服务地址和计划参数。只在明确获批的测试租户及有效授权时段使用。撤销时立即停止进程和回收临时权限。

- schedule.json 记录计划摘要、间隔和预算。
- index.jsonl 逐行记录已完成或错过的时段。
- run-NNN.json 记录该轮工具调用的状态、断言、目录核对和耗时。报告可能包含内部工具名和字段名。
- 正常结束返回 0。有失败、缺测或执行中止返回 1。配置、输入或输出路径错误返回 2。

## 网页与 CLI 交叉复测

[网页报告](example/browser.json)和 [CLI 报告](example/cli.json)来自同一份计划。两次通过的都是三项，分别从网页和命令行直连线上合成市场。可将这两个文件交给[复测对比](https://mcpservertest.com/retest/)，或在本机运行以下命令。

```sh
node mcptest.mjs retest monitor/example/browser.json monitor/example/cli.json --json
```
