# 终端回答验收 · Terminal answer review

工具返回了正确的计费重量，终端回答却称它为金额。这一层专门检查终端交给用户的最后一句话。输入是已有的调用记录、获批问题和单独编写的评分规则。整个过程离线运行，不启动模型或客户端。

## 复现包裹实验

从项目根目录运行，使用 Node.js 22.12+，不需要安装 npm 包。

```sh
node --test answer_review/test.mjs
node answer_review/replay.mjs
node answer_review/replay.mjs --lang en
node answer_review/replay.mjs --json
```

[中文回放](replay.zh.md) · [English replay](replay.en.md) · [逐题 JSON](evidence.json) · [评分规则](parcel.rules.json) · [原手审表](../parcel_lab/README.md)

3 个题组 × 2 个真实客户端 × 每组 10 题，共 60 条已有记录。40 条有完整调用证据，37 条满足回答规则。WorkBuddy 的 specific 第 2 题、fee 第 2 和第 5 题数字正确，业务概念用错。手审与规则逐条差异为 0。**规则是在阅读这批历史结果后写的**，本次统计属于回放。评估新版本时，先保存规则与获批问题，再采集另一批报告。

回放从原表独立提取 ✓、×、—、△，分别映射为 PASS、WRONG_TOOL、NO_CALL、WRONG_CONCEPT。规则命中禁用概念时按 WRONG_CONCEPT 对照。逐题 JSON 保留 manual、outcome、status、issues 和 disagreement，差异索引见 differences。回放命令以成功生成对照表为退出成功条件。发布门禁请用下方单报告命令。

## 验收自己的报告

1. 准备 [agent_trial](../agent_trial/) 的完整 `agent-trial/1` 报告以及运行时使用的 `mcp-selection/1` 原问题文件。报告需要保留最终回答。问题顺序、内容、绑定计划或目录变化时，必须重新审批，生成新题集的规则。
2. 生成私有规则骨架。文件中包含题目 ID 和题集哈希，不包含问题正文。给每个 ID 编写至少一个正向要求，保留原有题集哈希。若已查看答案才编写规则，将 basis 改为 replay。
3. 执行单报告评分。默认输出中文 Markdown，英文使用 `--lang en`，机器结果使用 `--json`。

```sh
node answer_review/cli.mjs template questions.json > rules.json
# 编辑 rules.json 再继续
node answer_review/cli.mjs trial.json questions.json rules.json
node answer_review/cli.mjs trial.json questions.json rules.json --lang en
node answer_review/cli.mjs trial.json questions.json rules.json --json
```

随仓可直接运行的案例，预期 8/10 通过，退出码 1。

```sh
node answer_review/cli.mjs parcel_lab/evidence/fee-workbuddy.json parcel_lab/evidence/fee-questions.json answer_review/parcel.rules.json
```

退出码 **0** 全部通过或模板生成成功，**1** 有题未通过，**2** 文件、参数或绑定错误。CLI 复用 [本地 JSON 读取器](../consent_review/review.mjs)，只读普通文件，每个最大 16 MiB，拒绝重复键。原始报告、问题文件、规则含有内部数据，请放在私有目录。输出报告只保留固定客户端枚举、序号、分类、规则位置和统计数据。分享前仍应确认这些统计可公开。

## 如何写单题规则

下面两个对象可以分别放入私有规则文件的 rules 数组。ID 必须与题目一一对应，规则顺序任意。

```json
[
  {
    "id": "P02",
    "quantities": [
      {"value":"1800","units":["克","g","grams"],"exact":1,"exclusive":true}
    ],
    "require": [["计费重","计费重量","billable weight"]],
    "forbid": ["结算金额","实重","actual weight"]
  },
  {
    "id":"P07",
    "order":[["山城","Hilltown"],["海湾","Bay"]],
    "counts":[{"terms":["山城","Hilltown","海湾","Bay"],"exact":2}]
  }
]
```

| 字段 | 判定方法 |
| --- | --- |
| quantities | 每个值用十进制字符串填写。数字后须紧跟 units 的任一单位，可有空白。默认至少一次。exact 指定精确正次数，exclusive 拒绝同单位其他数值。 |
| orTerms | 放在单个 quantity 内，例如零欠费可填写 `["无需补交","nothing due"]`。仅当没有识别到该单位数值时使用，与 exact 互斥。 |
| require | 每组至少出现一个同义词，各组均须满足。 |
| forbid | 任意一个禁用词出现即失败。 |
| order | 至少两组，按每组任一同义词的首次出现位置比较，区间不能重叠。 |
| counts | 每组 terms 按从左到右、同起点最长优先、互不重叠计算，exact 可为零。只填零次或禁用词不能独立通过。 |

规则中的数组至多 16 项，单个词或数值字符串最长 128 个字符。词按字面匹配，统一大小写、全角形式和连续空格，忽略相邻汉字之间的空格、回答中的双星号和反引号。英文使用 ASCII 单词边界。数字判定支持十进制小数、正负号、中文正负、英文逗号千分位，例如 `−1,800.00` 与 `-1800` 等价。数字不经过浮点转换。请为数值使用 quantities，避免把数值写进普通词组规则。

按明确单位评分，不换算重量、币种或时间，不解析科学记数法、中文数字、单位前缀或欧洲式小数。若同一答案应有多个同单位数值，分别填写 quantities 并关闭 exclusive。词组规则只检查给定短语，无法自动判断否定、引述、因果、单位所属对象或未列入规则的额外地点。遇到这些题型，保留人工复核。题集哈希检查文档一致性，审批来源与原始证据真实性由操作方管理。

## 浏览器与 Node 集成

将 [review.mjs](review.mjs) 和 [agent_trial/compare.mjs](../agent_trial/compare.mjs) 按相对路径一起提供。使用支持 Web Crypto、structuredClone 的 HTTPS 或 localhost 页面。在用户本机将三个 JSON 文件解析为普通对象，调用以下接口。该模块只使用内存，不读取文件或发起请求。

```js
import {template, review, markdown} from './answer_review/review.mjs'

const draft = await template(questions)
const report = await review(trial, questions, rules)
const passed = report.summary.passed === report.summary.total
const english = markdown(report, 'en')
const chinese = markdown(report, 'zh')
const json = JSON.stringify(report, null, 2)
```

markdown 只接受本模块刚签发的冻结对象。重开页面后，请用原始输入重新评分。题集摘要与 agent_trial 一致，递归排序对象键后取 SHA-256，保留数组顺序。rules.questionsHashes 可显式列入最多 32 个获批题集哈希，仅适合同一组 ID 及同一答案标准的题目变体。basis 是规则作者声明的 independent 或 replay，程序不推测规则撰写时间。

| 结果 | 含义 |
| --- | --- |
| NO_EVIDENCE | 未调用、调用被拦截、服务端或客户端断言失败等。原始分类见 outcome。猜中答案也不通过。 |
| MISSING_ANSWER | 已有完整调用证据，缺少可评分的最终回答。 |
| FAIL | 有证据和原文，至少一项规则未满足。issues.index 从 1 开始，对应当前题的规则数组。 |
| PASS | 原始证据完整，全部规则通过。 |

问题绑定失败为 QUESTION_BINDING，规则集不匹配为 RULE_BINDING，输入格式问题为 INVALID_TRIAL、INVALID_QUESTIONS 或 INVALID_RULES。单题诊断中 QUANTITY、QUANTITY_COUNT、EXTRA_VALUE 对应 quantities，MISSING_TERM 对应 require，FORBIDDEN 对应 forbid，COUNT 对应 counts，ORDER、MISSING_STEP 对应 order。
