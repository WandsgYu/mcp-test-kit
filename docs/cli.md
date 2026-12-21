# MCP Server Test 命令行

从仓库根目录执行，基础流程只需 Node.js 22+。无需安装 npm 依赖。

## 第一次运行

```sh
node mcptest.mjs --help
node mcptest.mjs doctor
node mcptest.mjs demo
node mcptest.mjs history
```

`demo` 启动本地合成铜市场，检查工具定义，按相同用例依次运行正常、故障和恢复版本，最后复跑仓库内已有的 24 条模型生成用例。完整演示预期得到 10/10、5/10、10/10，故障轮另发现一处描述问题。六项预设故障均被定位且恢复轮通过，演示才成功。生成报告和证据不消耗 API 额度。

每次演示在用户目录下的 `~/.local/share/mcptest/runs/` 新建独立文件夹。可用环境变量 MCPTEST_HOME 指定其他私有目录。运行结束后复制 history 中的 ID 读取报告。命令只读已有文件。

```sh
node mcptest.mjs history --json
node mcptest.mjs report --run-id RUN_ID
node mcptest.mjs report --run-id RUN_ID --fix
```

`demo`、`test`、`run` 可加 `--out 新目录`。自选目录不登记到默认历史，请通过 `node mcptest.mjs report --dir 新目录` 读取。

## 检查服务

下列命令依次完成 stdio 连接、工具发现、静态分析、一次显式调用和版本比较。请在 `--` 前提供 CLI 选项，分隔符后是可信服务的启动命令。子进程以你的权限执行并继承环境变量。

```sh
node mcptest.mjs connect -- node acceptance/server.mjs
node mcptest.mjs inspect --out v1 -- node acceptance/server.mjs
node mcptest.mjs analyze --out v2 -- node acceptance/server.mjs --faulty
node mcptest.mjs call --tool get_price --args '{}' --contains 72150 -- node acceptance/server.mjs
node mcptest.mjs diff v1.json v2.json --out delta
```

`check` 与 `connect` 均完成握手和工具发现。`analyze` 与 `inspect` 均输出工具与能力目录、协议步骤和工具设计诊断。参数 `--out` 在这些命令中是文件前缀。使用 URL 可连接远程服务。私有地址和测试凭证放在受控环境中，命令行通过 `--token-env` 传递变量名。完整快照可能包含业务描述、字段和资源路径，请勿直接对外发送。

```sh
node mcptest.mjs check https://example.org/mcp --token-env MCP_TOKEN
node mcptest.mjs inspect https://example.org/mcp --token-env MCP_TOKEN --out inventory
```

`call` 会发送真实工具请求。使用 URL 或 stdio 时，先确认参数和副作用。若提供 `--config`，只接受该计划内完全匹配的工具及参数。

## 接入自己的业务

参考[计划说明](../universal/README.md)及[合成示例](../universal/copper.json)。JSON 计划固定服务地址、只读授权、工具范围、测试参数、预期、单步超时和总预算。将客户计划、凭证和证据保存在仓库外。计划文件上限 2 MiB。`validate` 只检查本地数据。

```sh
node mcptest.mjs validate --config private/plan.json
node mcptest.mjs test --config private/plan.json --token-env MCP_TOKEN --out release-01
node mcptest.mjs run --config private/plan.json --token-env MCP_TOKEN --baseline release-01/report.json --out release-02
node mcptest.mjs report --dir release-02 --fix
```

- `test` 先执行目录和协议分析，再单独运行计划中的授权用例。两部分各自建立会话，业务用例的预算从第二个会话开始计算。静态检查失败时仍尝试计划内的业务检查，并将整体标记为失败。
- `run` 只执行业务用例。复测要求计划与完整基线完全相同，输出标明回归、恢复或保持原状。
- `catalog.json`、`catalog.md` 和 `catalog.Fix.md` 保存目录分析。`report.json` 保存业务记录，`events.jsonl` 保存请求步骤，`report.md` 和 `Fix.md` 用于阅读和修复。`summary.json` 保存整体状态。
- 计划中的标准答案由业务负责人审核。命令不会将客户计划自动交给模型，也不会从模型推断结果创建业务断言。

## 多客户端、离线交接和模型

```sh
node mcptest.mjs harness list
node mcptest.mjs service-demo --clients sdk --out sdk-smoke
node mcptest.mjs service https://example.org/mcp --clients codex sdk --out client-discovery
node mcptest.mjs handoff pack v1.json v2.json handoff-01
node mcptest.mjs verify
```

`doctor` 和 `harness list` 检查 Node、Python、MCP Python SDK 和可执行文件可见性。它们不登录也不启动推理。多客户端服务需要 Python 3.11+，推荐 3.12，可将 MCPTEST_PYTHON 指向虚拟环境的解释器。客户目标的 `service` 默认发现工具，凭证只从 MCP_TOKEN 读取。指定测试集与显式授权的步骤见[多客户端代测](../service/README.md)。

`handoff` 支持 pack、report、restore、replay，详见[离线交接](../onboarding/README.md)。`verify` 用仓库内的合成服务复跑现有模型用例。

下面两条命令会发起真实模型回合，使用当前 Codex CLI 的 ChatGPT 订阅额度。只针对内置合成服务，要求已登录订阅、显式 `--use-subscription` 和未使用过的输出目录。前一条生成并复跑 20–40 条用例，后一条执行五个真实客户端问题。无需提供 API Key。

```sh
node mcptest.mjs generate --count 24 --out next-suite --use-subscription
node mcptest.mjs harness codex --out next-harness --use-subscription
```

## 退出码

| 退出码 | 含义 |
| --- | --- |
| 0 | 操作完成或检测通过 |
| 1 | 检查失败、调用失败、发现破坏性变更或下游适配器执行失败 |
| 2 | 用法错误、依赖缺失、文件路径冲突、无法读取配置或缺少模型授权 |

```sh
node --test tests/cli.test.mjs
```

## 设计用例和复测

用快照起草测试，给业务人员审核。脚本生成的候选项没有调用权限。选定项目后，填写只读授权、调用参数和来自独立业务依据的断言。完整的输入示例见[用例设计](../design/README.md)。

```sh
node mcptest.mjs inspect --out current https://mcpservertest.com/mcp
node mcptest.mjs design draft current.json proposals
node mcptest.mjs design select proposals/draft.json review.json C008 C015
```

审核后再编译。执行器在调用前复核工具目录，遇到版本和工具变化会停止，重新评审快照后再运行。

```sh
node mcptest.mjs design compile current.json proposals/draft.json review.json approved
node mcptest.mjs run --config approved/plan.json --out first
node mcptest.mjs design verify approved/manifest.json first/report.json
```

在同一计划的两次完整运行间比较结果。附带的三份文件取自本地合成实验。实际使用时改为自己的报告路径。命令也可用[浏览器复测](https://mcpservertest.com/retest/)完成。

```sh
node mcptest.mjs retest web/retest/normal.json web/retest/faulty.json --out regression.md --json
node mcptest.mjs retest web/retest/faulty.json web/retest/restored.json --out recovered.md --json
```

首条命令主动展示故障，返回 1。第二条展示恢复，返回 0。参数、文件或计划不匹配返回 2。仅工具定义发生改变时计入 definitionsChanged，业务断言全部通过时返回 0。用 --en 生成英文修复单。

## 按发布窗口复测

用 [monitor](../monitor/README.md) 在预计的发布窗口内限定执行次数和工具调用预算，通过 [trend](../regression/README.md) 生成多轮结果。用 [channels](../channels/README.md) 在本地比对单个工具返回的文本和结构化对象。

```sh
node mcptest.mjs trend --demo --out sample-trend
node mcptest.mjs channels result.json
```

channels 接收工具响应的 result 对象。相同、不同、输入错误和无法直接比较分别返回 0、1、2、3。

## Share an offline report

Generate a self-contained HTML file from a business run. The second command compares completed runs from the same plan. Choose a fresh output path each time.

```sh
node mcptest.mjs render web/retest/faulty.json --out run.html --en
node mcptest.mjs render web/retest/restored.json --before web/retest/faulty.json --out fixed.html --anonymous
```

Open the file locally and expand any row to see its checks and JSON references. The file contains no scripts, external assets, arguments, endpoint or returned values. By default it includes case IDs, tool names, paths, plan hash and run ID. Use `--anonymous` to replace those names with ordinal labels and omit both identifiers. Dates, durations, protocol, counts and status codes remain visible. Review the file before sharing it.

## Select a protocol version

Offer the target client's version when collecting the approval snapshot. Review both the offered and negotiated versions. A v2 business plan requests its approved protocol and checks the actual negotiated result before any tool call.

```sh
node mcptest.mjs inspect --protocol 2025-06-18 --out client-version https://mcpservertest.com/mcp
```

## 指定握手版本

计划绑定协商后的协议。检查客户环境前，在连接测试页选择客户端实际请求的版本，或在命令行指定版本。服务端可以协商为另一个版本，先核对结果再生成计划。

```sh
node mcptest.mjs inspect --protocol 2025-06-18 --out codex https://mcpservertest.com/mcp
```

## 让本地模型起草自然语言问题

需要本机可信并兼容 OpenAI Chat Completions 的推理服务。示例使用 9166 端口。首条命令只起草问题，逐题检查并保存后再执行第二条，模型会看到真实工具定义和问题。两步均不向 MCP 发送请求。

```sh
node mcptest.mjs questions selection/example/snapshot.json monitor/example/plan.json --model qwen-local --port 9166 --allow-local-model --out draft
node mcptest.mjs route run selection/example/snapshot.json monitor/example/plan.json draft/questions.json --model qwen-local --port 9166 --allow-local-model --out decisions
```

[问题生成记录](../case_writer/README.md) · [如何判断工具和参数选择](../selection/README.md)

## 同计划跨客户端对比

```sh
node mcptest.mjs client compare raw_client/evidence/normal.jsonl
node mcptest.mjs client compare raw_client/evidence/faulty.jsonl --lang en
```

两份示例的退出状态都是 1。正常组第三项未出现在 WorkBuddy 的模型请求中，故障组还出现业务断言失败。每行是一款客户端的记录。也可以传入同一计划的两份 JSON，顺序任意。比较过程不联网。退出 0 表示全部用例在两款客户端均通过，2 表示输入不满足比较条件。

在 Mac 上实跑自己的计划，需要 Node.js 24、已安装的指定版本客户端和单独授权。见[准备与复测](../raw_client/README.md)。原始报告留在本机。

## 多端核对与脱敏交接

[在网页核对](https://mcpservertest.com/parity/)或用 CLI 读取本机文件。第一条使用真实采集的合成样本。第二条传入自己同名同结构的两份数据。不同路径、单位或时点请手动配置 [map.json](../parity/README.md)。

```sh
node mcptest.mjs parity --map parity/live/map.json --web parity/live/web.json --api parity/live/api.json --mcp parity/live/mcp.json
node mcptest.mjs parity --auto --api api.json --mcp mcp.json
```

交接 Pi 与 WorkBuddy Code CLI 的结果时，使用[离线交接命令](../client_pack/README.md)。下列命令直接读取随包提供的合成数据。先检查 case.md 全文和文件末尾的 JSON，再决定是否交给测试人员。两轮交接用 share retest。

```sh
node mcptest.mjs share pack private-summary raw_client/evidence/normal.jsonl
node mcptest.mjs share review private-summary/case.md
```

## 生成修复单

```sh
node mcptest.mjs repair --config mcp-plan.json --report first/report.json --out Fix.md
node repair_lab/verify.mjs
```

第一条在本机生成针对失败用例的[修复任务](../repair/README.md)。需要在一份文件中交接参数和期望值时，使用 --examples 并确认每个值可以共享。第二条独立复跑[合成仓库两版真实补丁](../repair_lab/README.md)，不调用模型。

## 执行前审查与五端对照

```sh
node mcptest.mjs quality monitor/example/plan.json
node mcptest.mjs quality case_quality/sample.json --json
node matrix/verify.mjs
```

[检查计划](../case_quality/README.md)完全离线。第二条使用含矛盾条件的合成计划，预期退出码 1。第三条核对四轮五端归档及公网实测记录。

按[客户端安装说明](../matrix/README.md)在 macOS 准备所需客户端后，可对自带的合成服务执行下列命令。输出路径必须是新目录。把 trial/matrix.json 放进[客户端对照页](https://mcpservertest.com/matrix/)即可查看每次调用的结构化结果、文本与回传判据。

```sh
node mcptest.mjs matrix --demo --clients codex,claude,pi,workbuddy,sdk --out trial
```
