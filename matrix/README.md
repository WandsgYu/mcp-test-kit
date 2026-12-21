# 用一份计划对照五个 MCP 客户端

[打开库存对照](https://mcpservertest.com/matrix/) · [四轮记录](evidence/) · [同一服务的公网执行](history/public.json)

同一个库存字段，结构化结果给数字 860，文本 JSON 给字符串 "860"。Pi 和 WorkBuddy 回传未通过，Codex、Claude Code 和 Python SDK 通过。只改结构化字段时，Python SDK 在第二项抛出输出校验异常，第三项没有发出请求。先把服务端两份结果从同一对象序列化，再处理客户端差异。

| 场景 | 主判据和回传均通过 | 实际调用 | HTTP POST |
| --- | ---: | ---: | ---: |
| 原始版本 | 14/15 | 14 | 62 |
| 文本库存改成字符串 | 12/15 | 14 | 62 |
| 结构化库存改成字符串 | 8/15 | 13 | 59 |
| 库存类型修复后 | 14/15 | 14 | 62 |

每轮均有一项历史查询在 WorkBuddy Code CLI 2.191.3 中不可见，该客户端只读了两页目录中的第一页。[分页实验](https://mcpservertest.com/reports/workbuddy-pagination/)另测了合并目录和交换顺序。四轮使用相同的只读计划、端口和工具定义。所有业务数据来自合成服务。

## 复现

任意支持 Node.js 22+ 的系统都能离线核对归档。

```sh
node matrix/verify.mjs
```

本机实际执行使用 macOS、Node 24、APFS 和 /usr/bin/sandbox-exec。在项目根目录操作，只准备需要的客户端。

- Codex 与 Claude Code 使用 PATH 中的原生可执行文件 codex、claude。测试版本为 0.179.0-alpha.5.1 与 2.1.353。使用 Python 3.12 驱动。若 PATH 指向 npm 启动脚本，请改为指向已安装的原生二进制文件。
- Python SDK 使用 PATH 中 python3.12 对应的 mcp 1.30.0。
- Pi 1.10.0 与 WorkBuddy Code CLI 2.191.3 使用 client_lab 锁文件。Node 可执行文件应放在 /Users 之外。

```sh
uv venv --python 3.12 .matrix-venv
uv pip install --python .matrix-venv/bin/python mcp==1.30.0
export PATH="$PWD/.matrix-venv/bin:$PATH"
npm ci --prefix client_lab --omit=optional --ignore-scripts --no-audit --no-fund
node mcptest.mjs matrix --demo --clients codex,claude,pi,workbuddy,sdk --out trial
node matrix/study.mjs four-rounds
```

第一条测试命令自带合成服务。若当前版本仍只读了一页，预期退出码为 1。第二条命令复跑四轮实验。输出目录必须是新的。若只想试 Python SDK，第一条测试命令改用 --clients sdk 即可。

## 接入自己的只读服务

从[连接测试](https://mcpservertest.com/test/)导出 v2 计划。逐项检查工具定义、入参、预期和样本使用授权。每个用例至少有一条 expect。仅使用允许交给本机客户端的测试数据。核对 URL 后独立输入地址。以下命令使用三条用例、两个客户端和两页目录。

```sh
umask 077
node mcptest.mjs matrix --config plan.json --endpoint https://example.org/mcp \
  --clients codex,sdk --max-calls 6 --max-posts 26 --out run-one --authorize-read-only
```

- 工具调用上限必须等于用例数乘以客户端数。固定 P 页目录、每个客户端 K 项时，每个会话最多发送 2 + P + K × (P + 1) 次 POST。客户端按顺序执行，每次调用前重读全部目录并核对定义。会话可额外使用 DELETE 释放资源。每个客户端独立使用计划的时间预算。
- 短效只读 Bearer 通过管道传递给 --token-stdin。参见[隐藏输入示例](../raw_client/README.md)。只有本地转发器持有上游令牌。令牌不得写进计划、命令参数和报告。
- Codex app-server 和 Python SDK 直接调用。Claude Code、Pi、WorkBuddy 使用本地脚本返回模型指令。转发器保留工具定义、顺序与分页边界，替换游标并单独协商上游连接。这里测工具发现、参数和结果回传。自然语言选路见[选路实验](../selection/README.md)。
- 退出码 0 为全部通过，1 为有差异或执行不完整，2 为启动或参数错误。服务主结果优先取 structuredContent。单个文本块另行判定，若两组判据结论不同，整轮返回 1。多个文本块、附件和自由文本应结合记录检查。
- matrix.md 可给开发者定位差异。matrix.json 可以在网页本机打开。用例与判据从 1 编号，报告省略目标、工具名、入参、原值和凭证。旧记录 history/first-interruption.json 保留改进 SDK 错误分类前的一次中断，未计入表格。
