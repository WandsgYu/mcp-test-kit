# Pi 构建任务测试

Pi 1.10.0 通过 stdio 和 Streamable HTTP 调用[构建任务服务](../acceptance/server.mjs)。正常组应通过全部八项业务检查；故障组将平均耗时的单位由毫秒改为秒，数值保持 72150。两条路径都应在首项检出单位错误并停止。

| 合成业务 | 正常结果 |
| --- | --- |
| 构建耗时与排队数 | 72150 毫秒，排队数 860 |
| 提交与完成 | 提交 120，完成 95，队列净增 25 |
| 中文指标检索 | “构建”匹配四条指标 |
| 耗时元数据 | 单位为毫秒 |
| 三日历史 | 三个耗时点，最新值 72150 |

## 调用路径与取证位置

[脚本](check.mjs) 在临时 HOME 中注册一个本机 Chat Completions 兼容端点，按[八条用例](../service/build.json)逐轮返回工具名和参数。模型指令由脚本固定。Pi CLI 负责发现两页工具、执行真实 MCP 调用并把结果带回下一次请求。测试采用 direct 工具暴露方式，工具白名单为 mcp__lab__*。没有在线模型、账号、云端目标或模型费用。

每轮核对 Pi 发给本机端点的八个工具名和上一次调用 ID，解析返回的合成日期、来源和业务字段。另从 Pi 的 JSON 事件流核对 tool_execution_start、tool_execution_end 的名称、参数、ID、错误标志与业务字段。正常组须收到最终文本和 agent_settled。记录里的耗时来自 Pi 工具事件，网络和推理时延不在测试范围内。

## 本机与 CI 复跑

在仓库根目录使用 Node.js 24。依赖安装需要访问 npm。已安装 [Pi 固定版本](../pi/package-lock.json) 时可以直接运行第二条命令。

```sh
npm ci --prefix pi --ignore-scripts --no-audit --no-fund
node pi_calls/verify.mjs
```

[验证器](verify.mjs) 依次打印四行 JSONL。前两行应为 PASS，后两行故意制造错误，须为 FAIL 且准确记录 get_duration.unit、毫秒、秒。只有四行都符合预期，验证器才返回 0。单独执行正常服务用 `node pi_calls/check.mjs`，故障服务用 `node pi_calls/check.mjs --faulty`，后者预期返回 1。

GitHub Actions 可在 Windows、macOS 和 Ubuntu 标准托管机器上使用同一 Node 命令。保留每组独立制品，以 transport 和 faulty 区分四行。仅将符合预期的两个 FAIL 计入故障检出，正常服务的通过率单独按 16 次工具调用统计。
