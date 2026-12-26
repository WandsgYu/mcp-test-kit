# 构建服务修复任务示例

执行 `node acceptance/run.mjs compare` 生成实际记录。

## C01 · get_duration · UNIT

- 请求参数 `{}`
- 检查项 unit
- 观察值 `"秒"`
- 期望值 `"毫秒"`
- 建议 按业务口径返回计量单位并检查换算。

## C02 · get_queued · SCHEMA

- 请求参数 `{}`
- 检查项 json_schema_valid
- 观察值 `{"date":"2026-12-20","source":"Demo CI","id":"queued","label":"构建排队数","unit":"个","value":"860"}`
- 期望值 `{"type":"object","properties":{"date":{"type":"string"},"source":{"type":"string"},"id":{"type":"string"},"label":{"type":"string"},"unit":{"type":"string"},"value":{"type":"number"}},"required":["date","source","id","label","unit","value"],"additionalProperties":false}`
- 建议 按声明输出数值字段，移除多余的字符串转换。

## C03 · get_completed · TOOL_EXECUTION

- 请求参数 `{}`
- 检查项 no_tool_error
- 观察值 `[{"type":"text","text":"Completed snapshot unavailable"}]`
- 期望值 `true`
- 建议 恢复完成快照读取，并检查 isError 标记。

## C05 · get_indicator_history · MISSING_DATA

- 请求参数 `{"days":3}`
- 检查项 durations.length
- 观察值 `2`
- 期望值 `3`
- 建议 保留时间窗口首日，按日期升序返回完整记录。

## C04 · get_submitted · TIMEOUT

- 请求参数 `{}`
- 检查项 duration_lte
- 观察值 `超过 650 毫秒`
- 期望值 `650`
- 建议 检查响应链路的阻塞等待，保证请求在预算内完成。

## QA-get_indicator_metadata · get_indicator_metadata · DESCRIPTION

- 请求参数 `"tools/list"`
- 检查项 USABILITY_RISK
- 观察值 `"查数据"`
- 期望值 `"明确参数、用途和返回内容"`
- 建议 写明查询对象、参数来源、输出字段和计量单位。

复测全部十项用例，检查两页工具目录及协议结果。
