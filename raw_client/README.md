# 在自己的 Mac 上用 Pi 和 WorkBuddy Code CLI 做只读业务验收

给定一份本地 [v2 计划](../design/README.md)，检查客户端把哪些 MCP 工具交给模型、能否逐项发出计划中的请求、服务返回值和客户端带回模型的结果能否分别通过业务断言。模型端是固定指令脚本，实际调用由已安装的 CLI 发出。全程无模型推理，无模型账号。

## 准备

macOS、Node.js 24、`/usr/bin/sandbox-exec` 和 APFS。Node 可执行文件须位于 /Users 之外。使用项目根目录及 [client_lab 锁文件](../client_lab/package-lock.json) 中的 Pi 1.10.0 和腾讯 WorkBuddy Code CLI 2.191.3。只需首次安装依赖时访问 npm。

```sh
npm ci --prefix client_lab --omit=optional --ignore-scripts --no-audit --no-fund
node --test raw_client/test.mjs
```

在自己的可信设备上，从网页导出的 v2 计划或 design 编译产物中核对目标、工具、入参、断言和时间预算。单独从服务配置确认目标地址。只用已获授权的只读测试环境和可供本机客户端读取的样本。下方的域名、计划路径均需替换。

```sh
umask 077
TARGET=https://example.org/mcp
PLAN="$HOME/private-tests/plan.json"
node raw_client/cli.mjs pi "$PLAN" --endpoint "$TARGET" --authorize-read-only > pi.json
node raw_client/cli.mjs workbuddy "$PLAN" --endpoint "$TARGET" --authorize-read-only > workbuddy.json
```

每条命令独立执行一轮。需要短效 Bearer 时，在 macOS 的 zsh 里通过隐藏输入和管道传递。输入令牌本身，省去 Bearer 前缀。不要将令牌填入计划或命令参数。

```sh
( set +x
  read -rs 'secret?短效只读令牌：' && builtin printf '%s' "$secret"
) | node raw_client/cli.mjs pi "$PLAN" --endpoint "$TARGET" --authorize-read-only --token-stdin > pi.json
```

使用完整 HTTPS 地址，或自有本机回环服务。携带令牌访问本地 HTTP 时只接受 127.0.0.1 或 [::1]。地址须为规范 URL，不能含账号、查询串或片段。目标会出现在本机进程参数里，路径也须无凭证。短效令牌由主进程在内存读取，仅上游转发器添加 Authorization。令牌不写配置、不传给 CLI。上游响应中出现原始令牌会停止转发。服务自身须避免在业务数据里包含其他敏感材料。

## 执行路径与限额

1. 要求授权开关、计划内只读授权和逐字匹配的独立地址。计划最多 2 MiB，仅接受使用 expect 的 v2 计划。允许列表与计划使用工具完全一致，每个工具必须显式声明 readOnlyHint 为 true，且无破坏性提示。参数触发 inspect 脱敏规则时拒绝运行。
2. 独立临时 HOME、空工作目录、最小环境和固定版本检查。客户端仅能出站至本机 MCP 和脚本端口。WorkBuddy 启动时还需要连接自身监听器。启动适配器把其 127.0.0.1 随机监听绑定到预选的单个本机端口，单独放行。沙盒限制文件读写和进程启动，禁用自动更新、遥测和会话保存。结束时删除临时目录。客户端会看到工具定义、请求参数和业务响应，崩溃或强制终止后需检查本机临时文件。
3. 主进程以 Streamable HTTP 初始化上游，手动拒绝重定向。读取所有分页，按 universal 的规则对照协议、服务身份、工具集和定义摘要。目录最多 100 页、10000 个工具、4 MiB。含被遮盖的定义时停止。下游提供本地握手、原始分页和工具定义，以本地游标替换服务游标。该路径测量转发条件下的工具行为，直接联网、原生鉴权和 CLI 对远端传输的实现需另测。
4. 每轮脚本查看客户端在模型请求中声明的精确函数名。工具不可见时跳过该项。每次仅发出一条计划指令，收到对应 MCP 请求时先消耗额度，再核对名称和参数。每次调用前均在原有会话重读所有页并核对绑定。实际转发仅使用计划内参数，无业务重试。遇到定义变化、额外调用、错误响应或超时停止。普通断言失败继续下一项。
5. 若目录每次 P 页、实际发起 N 项业务调用，通常有 2 + P + N × (P + 1) 次上游 POST。有会话 ID 时另尝试一次 DELETE 释放会话。服务请求可能计费，请预先确认配额。本命令未接入 customer_run 的票据或成本限制。单次请求遵守 timeoutMs，整轮 budgetMs 包含复制依赖和客户端启动，建议至少 60 秒。清理另计。

## 读报告

标准输出一行 `mcp-local-client/1` JSON。0 表示全部通过，1 表示有不可见、失败或运行中断，2 表示输入未通过检查。按计划原顺序编号，从 1 开始。报告省略计划内容、名称、参数、响应值、URL、令牌和客户端原始日志。软件版本、耗时和目录数量仍可反映环境信息。

| 字段或代码 | 位置和含义 |
| --- | --- |
| completed / ok | 会话是否正常结束，以及所有用例是否通过 |
| clientPages / scans | 客户端实际读取的页数，以及上游每次全目录核对的统计 |
| requests / attempted | 上游 POST 尝试次数，以及该项是否开始发起业务调用 |
| NOT_VISIBLE | 当轮提交给模型的工具列表里没有精确名称。该项未调用。检查分页和名称转换 |
| server | 优先检验 structuredContent，否则检验单条文本。failed 使用从 1 开始的断言序号 |
| client | 核对带对应调用 ID 的模型工具消息。Pi 按文本解析，WorkBuddy 先解出消息内的 text 块 |
| SERVER_ASSERTION / ASSERTION | 前者表示服务端结果未通过，后者表示服务端通过而客户端回传未通过。两边都失败时保留两份明细 |
| CLIENT_FORMAT / AMBIGUOUS_TEXT | 回传格式无法按该客户端的文本结构解析，或没有唯一文本块可检验 |
| TOOL_DEFINITION_CHANGED / SERVER_CHANGED | 目录定义或服务身份与计划绑定不同，本次停止 |

## 本机合成复测

```sh
node raw_client/demo.mjs pi
node raw_client/demo.mjs workbuddy
node raw_client/demo.mjs pi --faulty
node raw_client/demo.mjs workbuddy --faulty
```

演示仅启动本仓库的本机合成服务。故障实验为固定故障服务单独生成绑定，保留原始判据。演示脚本退出码表示观测与预设实验是否一致，业务结果查看每行 ok 及 results。

[本机四轮记录](macos-arm64.jsonl) 中，Pi 获取两页，正常组通过三项，故障组检出单位、库存类型和历史记录长度异常。WorkBuddy 获取第一页，正常组通过两项，三日历史未进入模型请求。故障组前两项的服务响应均未通过；库存项客户端回传标记 CLIENT_FORMAT。独立测试还用两页仓储合成服务、只读模拟令牌和自定义参数实跑两个 CLI，并检查隔离、目录变化、拒绝重复调用和敏感信息过滤。

## 同一计划的双客户端对比

运行报告中的 `planHash` 与 universal 的 validate 返回值一致，使用完整 v2 计划的规范化 JSON 计算 SHA-256，包含目标地址和断言。上游实际协商版本写入 `protocol`，尚未完成初始化时为空。比较要求两份报告都正常结束，业务检查可以失败。报告摘要可用于对齐输入，来源和真实性需保留独立执行记录。低熵业务输入可能被摘要关联，分享前请先审核。

```sh
node raw_client/cli.mjs compare pi.json workbuddy.json
node raw_client/cli.mjs compare pi.json workbuddy.json --lang en
node raw_client/cli.mjs compare pi.json workbuddy.json --json
node raw_client/cli.mjs compare raw_client/evidence/normal.jsonl
node raw_client/cli.mjs compare raw_client/evidence/faulty.jsonl --lang en
```

两份 JSON 顺序任意，也可输入一个恰好两行的 JSONL。文件最大 256 KiB。退出 0 表示两端全部通过，1 表示存在非通过项且已生成报告，2 表示拒绝比较。输出中只保留受限字段，包括摘要、环境版本、目录统计、耗时、结果码和失败断言序号。以下命令重新冷启动四个独立 CLI 会话。每对共用同一个临时目标，保留原始分页。

```sh
node raw_client/demo.mjs both > normal-pair.jsonl
node raw_client/demo.mjs both --faulty > faulty-pair.jsonl
node --test raw_client/test.mjs raw_client/compare.test.mjs
```

[正常组原始记录](evidence/normal.jsonl) 与 [故障组原始记录](evidence/faulty.jsonl) 分别对应 [中文诊断](evidence/normal.zh.md) 和 [英文诊断](evidence/faulty.en.md)。正常组两端共同通过 2 项，故障组共同通过 0 项。两组的第三项都只有 Pi 声明了工具。旧版 macos-arm64.jsonl 保留原样，缺少计划绑定信息，比较时会被拒绝。

### 浏览器和 Node.js

`compare.mjs` 无依赖。将两份 JSON 解析为对象后交给 compare，生成不可变比较结果。markdown 接收同一模块本次 compare 返回的对象。页面展示请使用 textContent。

```js
import {compare, markdown} from './compare.mjs'
const result = compare([piReport, workbuddyReport])
const chinese = markdown(result)
const english = markdown(result, 'en')
```

- `summary` 按用例计数。total 为总项数，bothPassed 为两端均通过，visibilityDifferences 为仅一端可见，bothHidden 为两端不可见。serverFailures、clientFailures、formatIssues 分别统计至少一端遇到该类问题的用例，同一项可以触发多类。
- `clients` 固定按 Pi、WorkBuddy 排列，clientPages 为实际读取页数，catalogPages 为首次上游目录总页数。cases 按原计划编号列出 pi、workbuddy 的独立判定和 signals。每端的 server 和 client 分别对应服务响应与客户端交给脚本的工具结果。
- compare 抛出的 error.code 为固定标识。PAIR_REQUIRED 或 DISTINCT_CLIENTS 表示材料不成对，INCOMPLETE 表示会话中断，BINDING_REQUIRED 表示缺少有效计划摘要或协议，PLAN_MISMATCH 和 PROTOCOL_MISMATCH 表示输入不一致。CATALOG_OR_CASE_COUNT 表示工具或用例数不同，INVALID_REPORT 表示报告结构或计数无法相互印证。
