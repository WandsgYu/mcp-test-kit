# 从铜市场 MCP 生成测试用例

在项目根目录运行 `node generation/verify.mjs`。此命令用 Node.js 22+ 读取现有用例，启动本地合成铜市场服务，逐项检查参数和返回字段，无需登录。

## 这批用例测了什么

2026-12-21 北京时间 05:03:31 至 05:04:21，Codex CLI 通过 ChatGPT 登录执行一次生成任务。输入为两页 [工具清单](copper/catalog.json)，共八个工具，模型和时间记录在 [来源记录](copper/origin.json)。[原始输出](copper/response.json) 经字段映射生成 [24 个独立用例](copper/cases.json)，含五个多工具场景。

| 用例 | 业务问题 | 执行计划 |
| --- | --- | --- |
| TC-0009 | 检索不存在的指标 | 查询“月球铜矿开采量”，查看空集合 |
| TC-0016 | 七日价格是否按时间排序 | 请求历史工具的天数上限 |
| TC-0021 | 当天净入库量是否能对账 | 分别读取到货、发运、净入库 |
| TC-0024 | 市场快照的统计日期是否一致 | 读取现货价格、库存、发运、到货 |

`verify.mjs` 复算 SHA-256，核对工具清单和每条记录，按标题、请求和调用计划分别去重，然后直调 32 次。检查项包括必填参数、整数范围、枚举、工具错误及输出必填字段。所有 32 次调用通过。模型提出的业务核对建议保存在 `assertions[].description`，带有 `expected_source: generated` 和 `requires_review: true`。工具选择由固定计划指定。

## 重新生成

需要已经通过 ChatGPT 登录的 Codex CLI。脚本仅向模型提供本地合成服务的公开定义和用例生成指令。每次生成占用订阅额度。目标目录须为新目录，数量范围为 20 至 40。

```sh
node generation/generate.mjs generation/run-02 24
node generation/verify.mjs generation/run-02
```

登录不可用时生成器报告 BLOCKED。生成期间使用临时目录、只读沙箱、临时会话并忽略用户配置。每次调用的内容可能不同，固定回归使用保留的文件。

## 编辑和复跑

复制整批文件到新目录，在 cases.json 修改提示词、预期参数或检查建议。每条用例内，expected_arguments 数组与 expected_tools 逐个对应。运行以下命令跳过与原始模型输出之间的逐字段比对，保留来源校验、去重和工具执行。

```sh
cp -R generation/copper generation/review-01
node generation/verify.mjs generation/review-01 --edited
```
