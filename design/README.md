# 从工具快照到只读验收计划

已有 `engine inspect` 快照时，设计、选择、编译和报告核对都在本地完成。四个命令只读写文件，不启动 MCP 服务、不访问网络、不调用模型。功能用例由确定性规则产生，标准答案由持有独立业务依据的审核人提供。

## 用演示构建演练

Node.js 22 及以上。从仓库根目录运行。若只想看完整自动化演练，执行 `node --test design/test.mjs`。该测试会启动回环 HTTP 服务，以合成样本填入审批数据。

手工演练时，第一终端运行以下命令。

```sh
node acceptance/server.mjs --port 3001
```

第二终端读取工具目录并挑选任务。以下路径用于合成演练，实际客户文件请保存在仓库外的私有目录。

```sh
node engine/cli.mjs inspect --out initial http://127.0.0.1:3001/mcp
node design/cli.mjs draft initial.json proposals
node design/cli.mjs select proposals/draft.json approval.json C008 C015
```

`proposals/review.md` 展示编号和设计目标。`draft.json` 记录字段、范围、数组路径和定义摘要，业务参数与断言为空。当前八个构建任务工具会形成 22 项候选。C008 核对近三日构建平均耗时的返回条数，C015 核对最新读数。编号取决于本次工具清单，换用客户快照时请按新清单选取。

## 审批

仅编辑 `approval.json`，保留 `format` 和 `draftHash`。先核实业务行为和测试租户权限，再填写以下字段。

- `endpoint` 为本机演练地址 `http://127.0.0.1:3001/mcp`。远程目标使用 HTTPS，计划中不存凭证。
- `allowedTools` 为 `["get_indicator_history","get_duration"]`，名称必须与选中项目完全一致。
- `selected` 使用下方数据。实际项目用独立报价单、数据快照或业务标准作为预期来源。每项都应提供 `expectedSource`，避免将此次 MCP 观察值复制成标准答案。
- 核对每个动作均为只读，最后将 `authorizeReadOnly` 改为 `true`。调整单步和总时限可使用 `timeoutMs` 和 `budgetMs`。

```json
[
  {
    "id": "C008",
    "tool": "get_indicator_history",
    "args": {"days": 3},
    "expect": [{"path":"durations","length":3}],
    "expectedSource": "演示构建固定样本，最近三个自然日"
  },
  {
    "id": "C015",
    "tool": "get_duration",
    "args": {},
    "expect": [{"path":"value","equals":72150},{"path":"unit","equals":"毫秒"}],
    "expectedSource": "演示构建固定样本，2026-12-20"
  }
]
```

## 编译、执行与核对

再读取一次当前目录，防止设计期间服务已升级。只有 `inspect` 和 `universal/run.mjs` 会访问指定的 MCP 地址。执行命令独立于审批步骤。

```sh
node engine/cli.mjs inspect --out current http://127.0.0.1:3001/mcp
node design/cli.mjs compile current.json proposals/draft.json approval.json approved
node universal/run.mjs approved/plan.json --out results
node design/cli.mjs verify approved/manifest.json results/report.json
```

若新增、移除工具，或协议、服务版本、能力、指令、工具定义发生变化，编译会停止。重新生成草案和审批文件即可。采集时间、页序、服务延迟不影响核对。草案和审批文件均无法直接通过业务运行器的校验。

`approved/plan.json` 含业务参数、断言及端点。请按机密材料保管。`approved/manifest.json` 保留工具名、分类、授权范围、审批与来源摘要，省略业务值。保留原始快照和审批文件以追溯。文件摘要用于比较内容，审批权限由团队自己的文件管理流程落实。

## 执行前目录绑定

编译生成 version 2 计划。运行器在同一会话中完成初始化及所有工具分页，然后按工具名排序并比对协议、服务名与版本、完整工具集合和每个工具的脱敏定义。目录一致才发送第一条业务调用。超时重连时同样检查，任何变化都会阻止后续调用。报告的 `preflight` 和最后一页 `tools/list` 事件保存预期与观察摘要、条数和判定码。首次比对失败时 `calls` 为 0，全部用例均为 BLOCKED。

工具排序、分页位置、对象键顺序和采集时间不会影响结果。数组顺序、说明、注解、输入与输出 Schema 都参与指纹，包括未选中工具。不同凭证可能看到不同目录，复测应保持租户和权限范围一致。脱敏替换掉的原始值无法从摘要中区分。已完成预检的会话内，服务仍可能在两次业务请求之间变更。

`verify` 复核预检和业务调用顺序、实际调用数量、逐案工具与事件、协议和定义指纹。退出 0 表示核对匹配且业务断言通过，1 表示记录匹配但业务存在失败，2 表示输入、审批、变更或追溯错误。旧版基础计划仍可使用，只有使用新编译器生成的计划要求目录绑定。

## 判据与限制

- 候选覆盖核心业务答案、枚举变化、上下边界、可选参数、数组条数、单位、日期与来源。最多选择 30 项，每条至少包含一项取值、范围、包含文本或数组长度断言。更多语法见 [业务运行器](../universal/README.md)。
- 写入和破坏风险根据常见动词及注解筛查。无只读注解的工具标记 UNKNOWN，仍需明确逐项授权。名称与声明无法证明实际行为，请始终使用只读租户。
- 输入预检覆盖常见类型、必填字段、附加字段策略、枚举、数值和长度。复杂组合、引用和业务约束需结合原始定义审核。边界模板取前 12 个参数，输出提示最多 40 条路径，深度最多 8 层。
- 草案仅支持工具名由英文字母、数字、点、下划线、连字符组成的目录。单文件最大 16 MiB，业务计划最大 2 MiB。目标文件和目录需使用新名称，避免覆盖历史。
