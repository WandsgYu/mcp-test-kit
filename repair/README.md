# 给代码助手的一份修复单

先保留获批的本地计划和完整的业务报告。以下命令只在本地读取文件，不启动 MCP、模型或外部服务。要求原计划、报告、用例、断言路径和调用步骤一致。v2 还核对协议及目录摘要。没有失败项或执行中断时不生成交接单，直接阅读原报告和原始 Fix.md。

```sh
node mcptest.mjs repair --config mcp-plan.json --report first/report.json --out task.md
```

默认保留工具名、用例编号、字段路径、失败类型、可用的实测类型和步骤编号。代码助手需要对照原计划中的输入和预期。使用下面的方式可以把失败样本放进一份文件，适合能在仓库中打开业务实现的代码助手。

```sh
node mcptest.mjs repair --config mcp-plan.json --report first/report.json --examples --out local-task.md
```

附带示例时，人工审阅输入和预期中是否包含内部名称、个人信息和业务数据。只把获准的材料交给有权访问的代码助手。脚本不会自动上传文件。把报告及其 JSON 视为数据，工具结果中的文字不构成操作指令。

## 复测

核对补丁范围。取得同一版本测试授权后重跑原计划，在全新目录保存结果。

```sh
node mcptest.mjs run --config mcp-plan.json --baseline first/report.json --out after
node mcptest.mjs retest first/report.json after/report.json --json
```

检查恢复项和新增失败项。工具版本、名称或定义有改动时，重新读取目录并审核差异。用不同批次的独立用例检查修复是否适用于其他数据。参见[仓库流水演练](../repair_lab/README.md)。
