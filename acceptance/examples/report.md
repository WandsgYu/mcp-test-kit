# MCPServerTest 构建服务检测报告示例

这是故障注入的预期结果。运行 `node acceptance/run.mjs compare` 后，在本地 runs 目录查看实际调用、耗时和运行编号。

| 用例 | 用户问题 | 工具 | 故障模式预期 |
|---|---|---|---|
| C01 | 最新构建平均耗时是多少毫秒？ | get_duration | UNIT |
| C02 | 今日构建排队数有多少个？ | get_queued | SCHEMA |
| C03 | 当天构建完成数是多少？ | get_completed | TOOL_EXECUTION |
| C04 | 当天构建提交数是多少？ | get_submitted | TIMEOUT |
| C05 | 按日期列出最近三天的构建平均耗时。 | get_indicator_history | MISSING_DATA |
| C06 | 演示构建有哪些构建指标？ | search_indicator | 通过 |
| C07 | duration 的单位是什么？ | get_indicator_metadata | 通过 |
| C08 | 今日队列净增多少个？ | compare_indicators | 通过 |
| C09 | 找不到的指标应返回空列表。 | search_indicator | 通过 |
| C10 | 检查零天输入的错误代码。 | get_indicator_history | 通过 |

另有一项工具说明过短的提示。参见 [修复清单](Fix.md)。
