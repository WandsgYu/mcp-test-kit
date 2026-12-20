# 铜市场 MCP 验收 · faulty

8f28ca0a-3699-4711-976d-6d4f93012351 · 2026-12-20T21:05:20.686Z · darwin arm64 · Node v24.24.0

copper-demo 1.0.0-faulty · MCP 2025-11-25 · direct-stdio

通过 5/10，失败 5，执行错误 0。工具覆盖 8/8。平均请求观察耗时 65.22 ms。

## 工具与设计

`get_price`、`get_inventory`、`get_shipment`、`get_arrival`、`search_indicator`、`get_indicator_metadata`、`compare_indicators`、`get_indicator_history`

工具描述共 226 字符，输入与输出定义共 3229 字节，设计风险 1 项。

## 协议与运行检查

- P001 初始化响应与请求对应 · PASS
- P002 协商 2025-11-25 · PASS
- P003 服务信息 · PASS
- P004 工具能力声明 · PASS
- P005 声明与发现一致 · PASS
- P006 工具目录可读取 · PASS
- P007 名称符合推荐格式 · PASS
- P008 名称唯一 · PASS
- P009 输入 Schema 子集 · PASS
- P010 输出 Schema 子集 · PASS
- P012 两页八项目录 · PASS
- P011 成功结果符合声明结构 · FAIL
- P013 越界参数返回 -32602 · PASS
- P014 记录超时事件 · PASS
- P015 子进程正常退出 · PASS

## 用例

| 编号 | 任务 | 结果 | ms | 事件 |
|---|---|---|---:|---|
| C01 | 最新铜价每吨多少元？ | FAIL | 0.09 | evt-13, evt-14, evt-15 |
| C02 | 今日铜库存有多少吨？ | FAIL | 0.05 | evt-18, evt-19, evt-20 |
| C03 | 当天铜发运量是多少？ | FAIL | 0.11 | evt-23, evt-24, evt-25 |
| C05 | 按日期列出最近三天的铜价。 | FAIL | 0.1 | evt-28, evt-29, evt-30 |
| C06 | 合成铜市场有哪些铜指标？ | PASS | 0.1 | evt-33, evt-34, evt-35 |
| C07 | price 的单位是什么？ | PASS | 0.09 | evt-38, evt-39, evt-40 |
| C08 | 今日净入库多少吨？ | PASS | 0.08 | evt-43, evt-44, evt-45 |
| C09 | 找不到的指标应返回空列表。 | PASS | 0.09 | evt-48, evt-49, evt-50 |
| C10 | 检查零天输入的错误代码。 | PASS | 0.06 | evt-53, evt-54, evt-55 |
| C04 | 当天铜到货量是多少？ | FAIL | 651.47 | evt-58, evt-59, evt-60 |

## 复现与复测

复现命令 `node acceptance/run.mjs faulty`。运行 `node acceptance/run.mjs compare` 比对正常、注入故障和切回正常后的全部用例。

- 合成数据，stdio 直接调用。
- Schema 检查限于 Demo 声明的关键字。
- 耗时包含超时截止前的等待，每项仅采样一次。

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
