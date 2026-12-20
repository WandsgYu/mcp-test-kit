# 库存明明是 42，为什么 Claude Code 发给模型的结果里没有 42？

我们给库存查询工具准备了两份返回值。文字写着「可售库存为 42」，结构化对象只有一个业务代码。Claude Code 2.1.353 调用成功后，发往模型接口的工具结果只剩下 `{"code":"INVENTORY"}`。换成查询不存在的仓库，文字「仓库不存在」保留了下来，错误码却消失了。

在这条调用链里，库存数和错误码各丢了一次。两个问题可以由服务端一次修好。

## 追踪同一次调用的输入和输出

2026 年 12 月 21 日，macOS 27.3 arm64。测试服务通过 stdio 提供两个分页工具。以下四条调用使用合成库存数据，每条都对照服务端日志。

| 输入 | 服务端文字 | 服务端结构化对象 | Claude Code 发往本地模型接口的工具结果 |
| --- | --- | --- | --- |
| 只传仓库 128 | 可售库存为 42 | `{"code":"INVENTORY"}` | `{"code":"INVENTORY"}` |
| 查询第二页的退货工具 | 退货数量为 2 | `{"code":"RETURNS"}` | `{"code":"RETURNS"}` |
| 将查询数量设为 0 | 数量必须大于零 | `{"code":"LIMIT_TOO_LOW"}` | 数量必须大于零 |
| 查询枚举以外的仓库 999 | 仓库不存在 | `{"code":"UNKNOWN_REGION"}` | 仓库不存在 |

后两条都带有错误标志。排查时先看实际发出的 `tool_result`，再判断下一步要改返回结构、工具描述还是上层提示词。

另一路在 Codex CLI 0.179.0-alpha.5.1 调用 app-server 的 `mcpServer/tool/call`。四次返回都保留了文字、结构化对象和错误标志。这个观察点在客户端 API 层。Claude Code 的观察点在发送给模型的 HTTP 请求层。两者处于不同位置，不能据此推断 Codex 模型最后收到了哪些字段。

## 修复与复测

用一个对象生成两份等价结果。成功时对象包含库存数，失败时包含业务错误码和可读原因。[MCP 工具规范](https://modelcontextprotocol.io/specification/2025-11-25/server/tools) 也建议把结构化内容序列化到文本块，兼容读取文本的客户端。

```js
function toolResult(data, isError = false) {
  return {
    content: [{ type: "text", text: JSON.stringify(data) }],
    structuredContent: data,
    isError
  }
}

toolResult({ code: "INVENTORY", message: "可售库存为 42", count: 42 })
toolResult({ code: "UNKNOWN_REGION", message: "仓库不存在" }, true)
```

其他条件不变，重跑同样的四条输入。两条成功结果都能读出数量，两个错误都能读出业务代码和原因。两种返回格式、两个客户端、每组四条输入，连续跑三轮，共 48 次工具调用。三轮输出去除时间戳后完全一致。[查看每轮记录](results.jsonl)

## 另外三个值得保留的回归用例

- **工具在第二页。** 两个客户端都跟随 `nextCursor` 获取第二页，成功调用退货工具。第一条库存工具的 128 个中文仓库枚举值在两处观察点都完整保留。Claude Code 将描述中的中文逗号转换成英文逗号。
- **省略默认参数。** 声明 `limit.default = 1` 后，两条路径送达服务端的请求仍然只有 `region`。在服务端实现默认值，避免依赖客户端自动填充。
- **提交枚举外的值。** `仓库-999` 在两条路径都抵达服务端。服务端仍需校验输入，并提供可供调用方修正的错误详情。

## 本机重跑

要求 macOS、Python 3.11 以上、PATH 下可找到上述版本的 codex 与 claude。运行时新建临时 HOME、独立工作目录和临时配置。Claude Code 使用本机回环地址上的 [Messages API 脚本](scripted.py) 固定发出工具指令。Codex 使用临时只读线程。未接入在线模型，本实验衡量客户端的参数与结果处理行为。

```sh
python3 -B compatibility/check.py > /tmp/inventory-comparison.jsonl
```

[执行器](check.py) 每轮输出四行，依次为两条原始路径和两条修复路径。[合成服务](catalog.py) 在回复前记录实际返回对象。输出中的 `events` 记录握手、翻页及参数，`cases` 依次对照服务端的 `sent` 和客户端观察点的 `seen`。脚本对上述版本的实际表现做断言。升级后若断言失败，应保留版本与新结果，重新检查行为变化。
