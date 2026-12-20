# 一份 Markdown 能否让 Codex 修复 MCP 工具？

合成仓库有两项只读工具。get_stock 返回指定业务日结束时的库存，list_movements 返回当天及以前已入账的流水编号。原实现按写入顺序取记录，把千克和克直接相加，遗漏截止当天，计入无效记录，还把库存数值格式化成了字符串。

## 结果

| 代码 | 同一份 9 项计划 | 独立 20 项计划 | Codex 可见材料 |
|---|---|---|---|
| [原版](before.mjs) | [3/9](evidence/before.md) | [3/20](evidence/holdout-before.md) | 未调用 |
| [第一次补丁](after.mjs) | [9/9](evidence/after.md) | [20/20](evidence/holdout-after.md) | 原函数、[计划](evidence/plan.json)、[报告](evidence/before.json)、[Fix.md](evidence/before.Fix.md) |
| [第二次补丁](single.mjs) | [9/9](evidence/single.md) | [20/20](evidence/holdout-single.md) | 原函数和[单文件修复单](evidence/brief.md) |

第二次从相同的原版重新开始。两次独立的 Codex CLI 0.179.0-alpha.5.1 临时只读会话请求 gpt-6.3-astra。代码注释说明了流水口径。两次都要求返回完整纯函数，禁止硬编码样本答案、调用工具或读文件。输入材料不含流水原表、保留集、上一次输出或答案。模型只返回候选代码。经审阅，两个实现均按整数克累加，再以千克返回，执行端才将代码接入本机回环测试服务。没有接触线上客户。

[第一次输入摘要与原输出](evidence/proposal.json) · [第二次输入摘要与原输出](evidence/brief-proposal.json) · [保留数据](holdout.mjs) · [保留计划](evidence/holdout-plan.json)

保留组使用新货号、新日期及另一批乱序记录。五个截止日期分别检查库存与三种条数限制，包括空集合、负数、同日排序和克级换算。两份计划都先跑原版，再保持各自地址、协议和目录摘要不变，分别复测两次。两版补丁都以原版为基线。

## 不调用模型的复现方法

Node 22 或 24，从工具包根目录运行。

```sh
node repair_lab/verify.mjs
node mcptest.mjs repair --config repair_lab/evidence/plan.json --report repair_lab/evidence/before.json --examples --out Warehouse.md
node mcptest.mjs retest repair_lab/evidence/before.json repair_lab/evidence/single.json --json
```

校验脚本比对归档代码与原始提案、输入文件摘要和 Markdown，启动回环 HTTP 服务，在空闲端口重新请求 87 次，逐条核对断言结果和恢复状态。原始计划保存当时的临时端口。用 verify.mjs 回放，避免向旧端口发送请求。用自己的报告时参见[修复单](../repair/README.md)。
