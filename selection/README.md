# 发布前，模型选得对工具吗？

从当前目录快照和已审查的 v2 计划生成问卷，每条用例写一句自然语言问题。模型每题只提议一次工具调用，程序在本地逐项比对工具名和完整参数。执行器不会调用 MCP。适合检查改名、工具说明和分页带来的变化。

本机 Qwen3-1.7B 4bit 实测同一份浏览器计划，完整目录 [3/3](example/full/selection.md)。模拟只读第一页 [2/3](example/first/selection.md)，三天价格工具排在第八，首轮不可见，因此跳过该题推理。两次共五次模型请求。使用固定系统指令直接请求本地模型，客户端端到端记录见[独立实测](https://mcpservertest.com/reports/#answers)。

## 运行自带样本

需要 Node 22+ 和自备、可信、支持工具调用的本地 OpenAI-compatible 服务。将下方端口和模型名替换成自己的配置。服务路径固定为本机 /v1/chat/completions，使用非流式消息。端口 9166 和 qwen-local 是实验环境配置。

```sh
node mcptest.mjs route run selection/example/snapshot.json monitor/example/plan.json selection/example/questions.json --model qwen-local --port 9166 --allow-local-model --out full
node mcptest.mjs route run selection/example/snapshot.json monitor/example/plan.json selection/example/questions.json --model qwen-local --port 9166 --allow-local-model --first-page --out first
```

退出码 0 表示全部精确命中，2 表示至少有一项未命中，1 表示输入、文件或模型服务出错。输出目录必须是新路径。每题最多 30 秒、256 输出 tokens、一次请求，无重试。首个模型接口错误后停止。请确认你的本地模型服务不会自行向外转发请求或调用外部工具。

## 用自己的工具目录

1. 在测试台保存 v2 业务计划为 plan.json。也可用 [design compile](../design/README.md) 生成计划。仅用自有合成数据和已获授权的目录。
2. 执行 `node mcptest.mjs inspect --out snapshot https://mcpservertest.com/mcp`。示范地址换成获授权目标。此步连接服务并读取工具目录。
3. 执行 `node mcptest.mjs route prepare snapshot.json plan.json --out questions.json`。逐项填写 text，保留编号、顺序和摘要。建议使用目标客户会说的话，避免在问题里暗示函数名。
4. 检查快照中的每个工具名、说明、输入 Schema 及问题文本。这些内容会送给你指定的本机服务，范围包括干扰项。最多 128 个工具，名称限字母、数字、下划线、连字符，最多 64 位。程序不把计划的参数或预期值拼入模型请求。
5. 将示例运行命令中的三个输入依次换成 snapshot.json、plan.json 和 questions.json。模型服务收到的是提议请求，任何工具名与参数都只作比对。多工具、等价路径、最终答案和实际业务值另做端到端测试。

题号 C001 对应计划的第一条用例，T001 对应快照的第一个工具。报告只保留序号、字段位置、模型标识、配置摘要、判定和计量信息。原始输入文件应留在私有目录，模型标识可能带内部信息，分享报告前请检查。

[为什么“近3日铜价”只给今天？96 次本地工具选择对照](phrasing/README.md)
