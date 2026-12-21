# 验收计划质量检查

在执行前检查 v2 计划中的判据是否能同时成立、有没有重复请求和遗漏的样本。所有分析在本机内存完成。检查器不会连接目标、运行测试、生成凭证、改写参数或授权调用。

## 命令行

使用 Node.js 22+，从仓库根目录运行。无需安装依赖。

```sh
node mcptest.mjs quality monitor/example/plan.json
node case_quality/cli.mjs repair_lab/evidence/plan.json --lang en
node case_quality/cli.mjs repair_lab/evidence/holdout-plan.json --json
node case_quality/cli.mjs case_quality/sample.json
node --test case_quality/test.mjs
```

默认输出中文 Markdown，`--lang en` 切换英文，`--json` 输出供程序读取的 `mcp-case-quality/1`。只将本地普通 JSON 文件传给 CLI。命令行复用仓库的 `consent_review/review.mjs` 读取和解析函数。

| 退出码 | 含义 |
| --- | --- |
| 0 | 没有检测出同一响应中的确定冲突。重复和建议仍会列出 |
| 1 | 存在 IMPOSSIBLE_RULE、CONFLICT 或 GROUP_CONFLICT，输出完整报告 |
| 2 | JSON、计划结构、读取权限、资源上限或命令选项不符合要求 |

[合成异常计划](sample.json) 使用保留域名，专供离线演示。第五项同时要求数组为空且每个元素符合条件。执行器的通配符要求数组非空。应拆成两个样本，一个期望空列表，一个核对非空列表的元素。第三、四项对相同参数提出不同预期，跨次调用的数据可能变化，因此只提示复核。示例命令以 1 退出。可对照 [中文报告](sample.zh.md)、[英文报告](sample.en.md) 与 [JSON](sample.report.json)。

## 网页与 Node 共用接口

`review.mjs` 是独立原生 ES 模块，无 Node 导入。网页构建时只需把该文件复制到静态目录，再从对应 URL 导入。优先传入工作台已构建的完整 v2 计划，也可在用户选择文件后本机解析。将分析与运行按钮分开，编辑后重新分析。

```js
import {review, markdown, advice} from './review.mjs'

function showQuality(plan, output, lang = 'zh') {
  try {
    const report = review(plan)
    output.textContent = markdown(report, lang)
    return report.findings.map(f => ({...f, text: advice(f.code, lang)}))
  } catch (error) {
    output.textContent = error.code === 'LIMIT'
      ? (lang === 'zh' ? '计划超出本地分析上限。' : 'The plan exceeds the local review limit.')
      : (lang === 'zh' ? '请选择完整的 v2 计划。' : 'Choose a complete v2 plan.')
    return []
  }
}
```

- `review(plan)` 同步读取已解析的 JSON，返回 format、summary 和 findings。summary 含实际使用的工具数量 tools、用例数 cases、断言数 assertions、已确认事实数 proven 和建议数 advisories。每个 expect 对象计一条，toolError 与 rpcError 各计一条。
- `findings[]` 仅含 kind、code 和适用的位置编号 case、rule、otherCase、otherRule。编号按输入数组从 1 开始。省略 otherCase 时，otherRule 属于当前用例。工具覆盖提示指向该工具首次出现的用例。整份计划的提示没有位置。
- `markdown(report, lang)` 只渲染固定文案、受控代码和数字。`advice(code, lang)` 返回单项修改建议。语言为 zh 或 en。
- 结构错误抛出 INVALID_PLAN，超过资源上限抛出 LIMIT。渲染时无效代码、语言和报告分别使用 INVALID_ADVICE 或 INVALID_REPORT。界面使用固定错误文案，避免输出本地 JSON 解析器的原始错误。

## 判读

**PROVEN** 记录可以直接从计划核对的事实。IMPOSSIBLE_RULE 是单条谓词不相容，CONFLICT 是一对断言互斥，GROUP_CONFLICT 是同字段多条条件合并后没有共同取值。DUPLICATE_RULE 和 DUPLICATE_CASE 指完全重复，保留重复样本做稳定性测试时可忽略。禁止仅按 proven 总数阻止发布。

**ADVISORY** 提示需要领域判断的项目。TYPE_ONLY、LENGTH_ONLY、CONTEXT_ONLY、SUBSTRING_ONLY 与 ONE_SIDED 分别提示只检查类型、长度与结构、单位等背景字段、文本片段或单侧区间。零长度和 null 类型本身可确定唯一结果，按精确判据处理。不同规则检查同一字段可能互补，REPEATED_PATH 仅提示合并机会。

工具及深层参数一致时按同一样本比较，忽略对象键序，保留数组顺序。完全重复的用例比较判据集合时忽略断言次序，保留次数。SAMPLE_CONFLICT 提示同一结果无法同时满足不同调用的判据，REPEATED_CALL 提示同一样本可考虑合并。每个新用例优先显示一个重复或冲突位置。时间变化、测试身份与外部状态仍需单独核对。

CHECK_BOUNDARY 只定位某个数值入参只出现一种取值的情况。CHECK_EMPTY_INPUT 检查常见查询字段，CHECK_EMPTY_LIST 寻找列表路径对应的显式空数组或零长度判据。NO_NEGATIVE 针对带参数且只有正常路径的工具，NO_SUCCESS 针对仅声明错误结果的工具。没有 Schema 和业务依据时，检查器不会推断具体上下限、空查询是否有效或应当返回的错误码。

## 范围与复现

对齐 universal 的等值、类型、数组长度、区间、文本、根值、下标和通配符语义。检查同路径条件、固定父对象与子字段、通配符与显式下标的交集。复杂的跨路径组合仍可能遗漏。检查器允许读取上下限倒置的判据并直接解释冲突。执行器会在计划校验阶段拒绝此类判据。实际执行仍需现有校验、目录绑定、审批与授权。

CLI 限 2 MiB 并拒绝重复键及超精度数字。浏览器调用方应先限制文件大小。核心限制为 30 项用例、每项 30 条断言、48 层 JSON、10 万个节点和约 200 万个文本码元。输出省略工具名、字段路径、用例 ID、地址、摘要、参数和预期值。条数和用例之间的关系仍可能反映内部流程。

回归覆盖仓内 3 份实际计划、32 项用例，另含 design 编译样本、异常组合样本和执行器对照。测试只调用 universal 的本地 validate 与 evaluate，并在 fetch 被禁止时加载浏览器模块。没有真实浏览器或远程服务参与。
