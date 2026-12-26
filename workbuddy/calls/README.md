# WorkBuddy 构建工具分页测试

[执行器](check.mjs) 用本地脚本给 WorkBuddy Code CLI 2.191.3 提供固定的模型指令。分别通过 stdio 和 Streamable HTTP 连接[合成构建服务](../../acceptance/server.mjs)，对比原分页、交换两页顺序、合并单页三种目录。每次运行按[八项预期](../../service/build.json)核对客户端声明的工具、实际调用和返回值。

| 目录布局 | 第一页提供的功能 |
| --- | --- |
| 原顺序 | 平均耗时、排队任务数、完成数、提交数 |
| 交换顺序 | 指标检索、元数据、队列净变化、历史耗时 |
| 合并单页 | 全部八个工具 |

## 复现与判读

在公开仓库手动运行 [工作流](ci.yml)。Windows 与 Linux 要求 GitHub 托管运行器，macOS 使用 sandbox-exec 和临时主目录。执行器仅访问本机合成 MCP 服务与脚本端点，依赖安装需要联网。

每台机器输出六行 discovery.jsonl。先核对事件中的 tools/list 和游标请求，再检查 declared、calls 和 missing。coverage 表示被实际调用的工具比例。即使 CLI 正常退出，也要检查是否有第二页的工具未被调用。脚本判断固定版本的分页行为是否符合基线，不能用工作流成功代替完整工具覆盖率。
