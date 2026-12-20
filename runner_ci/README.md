# 三系统客户端回归 · 公开合成铜市场

固定比较 Pi 1.10.0 和腾讯 WorkBuddy Code CLI 2.191.3。每个系统执行四轮。两个客户端分别接收保留上游分页的 4 + 4 目录，以及本机代理合并后的单页 8 工具目录。测试使用真实 CLI 和脚本模型，模型推理次数为零。

## 本机演练

[本机记录](local-macos.jsonl) 来自 macOS arm64、Node 24.24.0 和[本仓的合成服务](../acceptance/server.mjs)。四次会话都走本机回环网络。表中为本机实测，云端结果请查看各次 Actions 产物。

| 客户端 | 目录 | 读取页数 | 首轮工具数 | 实际业务调用 | 服务与客户端双侧通过 |
| --- | --- | ---: | ---: | ---: | ---: |
| Pi | 原分页 | 2 | 8 | 3 | 3/3 |
| Pi | 合并 | 1 | 8 | 3 | 3/3 |
| WorkBuddy Code CLI | 原分页 | 1 | 4 | 2 | 2/3 |
| WorkBuddy Code CLI | 合并 | 1 | 8 | 3 | 3/3 |

本机四轮合计 11 次业务调用、49 次上游 HTTP POST。WorkBuddy Code CLI 在原分页时没有向脚本模型声明历史查询工具。代理合并后，同一 CLI 带回三条历史记录。

本机要求 macOS、APFS、sandbox-exec，Node 24 可执行文件位于 /Users 之外。依赖安装后，演练脚本仅使用本机合成服务。不要覆盖随仓归档的实测文件。

```sh
npm ci --prefix client_lab --omit=optional --ignore-scripts --no-audit --no-fund
node --test runner_ci/test.mjs
node runner_ci/rehearse.mjs
```

## 公共仓库手动回归

把 [workflow.yml](workflow.yml) 原样放在 `.github/workflows/runner-ci.yml`。工作流名称保持 Public copper client regression。保留 runner_ci 目录全部文件，以及仓库中的 client_lab 锁文件、raw_client/guard.mjs、raw_client/isolate.mjs、model_clients/relay.mjs、engine、universal、monitor/example/plan.json 和 acceptance/server.mjs。

仅限 WandsgYu/mcp-test-kit 公共仓库 main 默认分支人工触发。在标准 Ubuntu、macOS 和 Windows 托管环境使用 Node 24。无用户输入项、仓库写权限或业务凭据。按触发提交拉取公开源码，关闭 npm 生命周期脚本。每个系统保留一个公开 JSONL 文件七天，另在工作流页面展示分组表格。单次最多 36 次合成业务调用、156 次上游 POST。若服务下发会话标识，每轮结束还会尝试一次 DELETE 释放会话。

唯一公网测试地址为 `https://mcpservertest.com/mcp`。程序复核[网页三项计划](../monitor/example/plan.json)的规范化 SHA-256、服务身份、协议、工具名称、完整定义和只读标注。口令、其他地址、自选计划、额外命令行参数和客户数据均没有输入入口。任何新计划都需要重新审阅代码和绑定摘要。

## 读取结果

上游和 CLI 各有独立的 Streamable HTTP 会话。代理读取完整目录并逐次复核绑定，下游本机握手使用新的游标。脚本模型仅在当轮工具列表存在精确函数名时下发指令。真实工具请求须和计划参数完全一致。记录覆盖代理条件下的分页和工具往返。客户端直接连公网、原生认证及模型自主选工具均需另测。

| 用例 | 工具 | 采集值 |
| --- | --- | --- |
| C01 | get_price | 单位 元/吨 |
| C02 | get_inventory | 库存数值 860 |
| C03 | get_indicator_history | days 为 3，prices 数组长度为 3 |

- origin 为 public-https 或 local-fixture。两种模式都保留同一网页计划的 planHash。本机演练只替换传输目的地。
- upstreamPages 和 presentedPages 分别为上游、代理提供的页大小。clientPages 为实际读取页数，firstTurnTools 为首轮请求中该服务的工具数。
- visible、attempted 分开表示工具可见、已尝试调用。server 和 client 各自判断上游结果及客户端带回模型的文本。upstreamValue 与 clientValue 只记录选定的合成值或数组长度。其余内容不进报告。
- ALL_PASS 要求两侧均通过，且声明和请求数量符合预期。KNOWN_PAGE_GAP 专指 WorkBuddy 原分页只读一页、仅前两项通过且 C03 不可见，保留 ok 为 false。其余不完整或不符结果记为 REGRESSION 并返回非零。工作流成功表示未新增回归，请同时看每组通过数。
- 本机演练及托管 macOS 的 WorkBuddy 使用 sandbox-exec。托管 macOS 的 Pi 1.10.0 在受限配置中查询版本时收到 SIGSEGV，普通临时目录返回正确版本。仅自有合成公开任务改用与另外两个系统相同的临时环境。客户运行器保持原隔离。托管 Pi 以及 Ubuntu 和 Windows 使用临时托管环境、独立主目录、最小环境和关闭遥测的设置，没有系统级出站隔离。请勿改成自托管或装入个人账号。

## 公网记录

每轮覆盖 Windows、macOS 和 Ubuntu 上各四个 CLI 会话。每次入口都连接同一个自有公网目标。合并页由本机代理构造。每次原分页 WorkBuddy 都缺少历史工具。

| 工作流 | 实际调用 | 工具不可见 | 启动中止的用例 | 上游 POST |
|---|---:|---:|---:|---:|
| [第一轮](https://github.com/WandsgYu/mcp-test-kit/actions/runs/50692311584) | 27 | 3 | 6 | 121 |
| [定位启动问题](https://github.com/WandsgYu/mcp-test-kit/actions/runs/50692657586) | 27 | 3 | 6 | 121 |
| [调整托管运行环境后](https://github.com/WandsgYu/mcp-test-kit/actions/runs/50692858623) | 33 | 3 | 0 | 147 |

[第三轮记录](archive/50692858623) 逐项核对服务和模型接口的返回值。每个系统 Pi 6/6，WorkBuddy 原分页 2/3、合并 3/3。前两次的失败分开计数。用以下命令核查全部 36 个会话，包括中止项，无需联网或安装客户端。

```sh
node runner_ci/verify.mjs
```
