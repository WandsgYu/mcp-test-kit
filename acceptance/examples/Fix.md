# MCP 修复任务 · 8f28ca0a-3699-4711-976d-6d4f93012351

复现 `node acceptance/run.mjs faulty`。证据见同目录 events.jsonl。

## C01 · get_price · UNIT

- 请求参数 `{}`
- 检查项 unit
- 观察值 `"元/千克"`
- 期望值 `"元/吨"`
- 证据 evt-13, evt-14, evt-15
- 建议 按业务口径返回计量单位并检查换算。

## C02 · get_inventory · SCHEMA

- 请求参数 `{}`
- 检查项 json_schema_valid
- 观察值 `{"date":"2026-12-20","source":"Synthetic Copper Exchange","id":"inventory","label":"铜库存","unit":"吨","value":"860"}`
- 期望值 `{"type":"object","properties":{"date":{"type":"string"},"source":{"type":"string"},"id":{"type":"string"},"label":{"type":"string"},"unit":{"type":"string"},"value":{"type":"number"}},"required":["date","source","id","label","unit","value"],"additionalProperties":false}`
- 证据 evt-18, evt-19, evt-20
- 建议 按声明输出数值字段，移除多余的字符串转换。

## C03 · get_shipment · TOOL_EXECUTION

- 请求参数 `{}`
- 检查项 no_tool_error
- 观察值 `[{"type":"text","text":"Shipment snapshot unavailable"}]`
- 期望值 `true`
- 证据 evt-23, evt-24, evt-25
- 建议 恢复发运快照读取，并检查 isError 标记。

## C05 · get_indicator_history · MISSING_DATA

- 请求参数 `{"days":3}`
- 检查项 prices.length
- 观察值 `2`
- 期望值 `3`
- 证据 evt-28, evt-29, evt-30
- 建议 保留时间窗口首日，按日期升序返回完整记录。

## C04 · get_arrival · TIMEOUT

- 请求参数 `{}`
- 检查项 duration_lte
- 观察值 `651.47`
- 期望值 `650`
- 证据 evt-58, evt-59, evt-60
- 建议 检查响应链路的阻塞等待，保证请求在预算内完成。

## QA-get_indicator_metadata · get_indicator_metadata · DESCRIPTION

- 请求参数 `"tools/list"`
- 检查项 USABILITY_RISK
- 观察值 `"查数据"`
- 期望值 `"明确参数、用途和返回内容"`
- 证据 evt-7, evt-8, evt-9, evt-10
- 建议 写明查询对象、参数来源、输出字段和计量单位。

复测全部十项用例，检查两页工具目录及协议结果。
