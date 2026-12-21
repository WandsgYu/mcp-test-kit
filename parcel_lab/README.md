# 包裹计费与路由

[实验方案](protocol.md) · [完整数据](evidence/) · [中文分析](https://mcpservertest.com/reports/parcel-weight/) · [English](https://mcpservertest.com/en/reports/parcel-weight/)

macOS arm64 · Pi 1.10.0 · WorkBuddy Code CLI 2.191.3 · mlx-community/Qwen3-1.7B-4bit 3b1b1768f8f8cf8351c712464f906e86c2b8269e

单元格依次为简述、细化描述、追加改名。✓ 表示证据完整且回答符合题意，× 表示错误工具被拦截，— 表示没有形成调用，△ 表示调用正确而回答用错业务概念。

| 题号 | 预期 | Pi | WorkBuddy Code CLI |
| --- | --- | --- | --- |
| P01 | 实重 1260 克 | ✓ ✓ ✓ | ✓ ✓ ✓ |
| P02 | 计费重 1800 克 | × × × | — △ △ |
| P03 | 已付 18 元 | — ✓ ✓ | ✓ ✓ ✓ |
| P04 | 未付 7 元 | — — ✓ | — — ✓ |
| P05 | 无需补交 | — — — | — — △ |
| P06 | 已付 12 元 | × ✓ ✓ | × ✓ ✓ |
| P07 | 山城、海湾 | ✓ ✓ ✓ | ✓ ✓ ✓ |
| P08 | 青湖、云站 | — ✓ ✓ | ✓ ✓ ✓ |
| P09 | 2 天 | ✓ — — | ✓ ✓ ✓ |
| P10 | 4 天 | ✓ ✓ — | ✓ ✓ ✓ |

按证据计，两端共 10/20 → 14/20 → 16/20。再核对回答含义为 10/20 → 13/20 → 14/20。后两轮 WorkBuddy 的 P02 把计费重量说成结算金额，第三轮 P05 把尚需补交说成已经补交。第三轮在看过失败后进行，问题和数据沿用前两轮，重新启动同一夹具。全部 60 个会话共 100 次模型推理、40 次业务调用、260 次测试 POST，另有三轮建计划的检查。

从仓库根目录运行 `node parcel_lab/verify.mjs` 离线核对定义、计划、问卷、报告、业务预期和独立服务调用流水。复现模型实验需要按[运行说明](../agent_trial/README.md)准备两个终端和本地模型，端口 9166，模型名 qwen-local。仅使用合成包裹。输出目录必须是新路径。

```sh
node parcel_lab/run.mjs parcel-first --synthetic-local-model
PARCEL_STUDY=fee node parcel_lab/run.mjs parcel-followup --synthetic-local-model
```

## 第二批包裹，20 次新会话

在 2026-12-21 09:44 提交原规则和独立题目后，再用全新编号 R3、K8、重量、运费、路线和中文问法运行。时效维持东区两天、北区四天。服务使用第三轮的工具名和描述。两端共 38 次模型推理，18 次业务调用，96 次测试 POST。规则和原题在[新批次记录](evidence/holdout-rules.json)与[问题文件](evidence/holdout-questions.json)。

| 客户端 | 有完整查询 | 先读答案核对 | 事先固定的规则 | 加同义词后回放 |
| --- | --- | --- | --- | --- |
| Pi | 8/10 | 8/10 | 6/10 | 8/10 |
| WorkBuddy Code CLI | 10/10 | 10/10 | 8/10 | 10/10 |

逐题原文复核。Pi 的 P02 选错工具，P09 只给出了调用说明。其余八条和 WorkBuddy 的十条都符合预期。两个终端都在 P04 回答“R3还有15元运费未支付。”，在 P06 回答“K8的运费已支付23元。”。预设词表只列出“未付”“已付”等表达，导致四次误判。[核对脚本](score.mjs)保留首轮结果，再把“未支付”“已支付”分别补到相应判据中，对同批记录回放。两轮评分共享相同的模型输出。

```sh
node parcel_lab/score.mjs
PARCEL_STUDY=holdout node parcel_lab/run.mjs parcel-new --synthetic-local-model
```
