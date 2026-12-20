# 双客户端匿名交接

适合已在客户 Mac 上用 [raw_client](../raw_client/README.md) 运行 Pi 和 WorkBuddy Code CLI 的团队。客户复核本机匿名记录，再自行决定是否交给运营。运营只需一份 Markdown 或 JSON 就能离线重算差异。程序没有联网、上传、模型调用或运行测试的入口。需要 Node.js 22+，从仓库根目录执行。

[查看本机合成服务示例](local-sample/case.md) · [同一份 JSON](local-sample/case.json)

## 客户导出首轮

准备同一计划的两份完整执行结果，保留原始文件。两端运行均须正常结束，业务判据可以失败。单份原始结果文件最多 256 KiB。新建目录放在本人独享的位置。

```sh
umask 077
D="$HOME/private-mcp-tests"
node client_pack/cli.mjs pack "$D/share-1" "$D/pi.json" "$D/workbuddy.json"
node client_pack/cli.mjs review "$D/share-1/case.md"
```

如果两个原始结果已在同一个 JSONL 中，用该文件替换两份 JSON，文件恰好两行，每行一个客户端。可选 `--plans "$D/plan.json"` 在本机额外核对计划摘要、协议、用例数量与判据序号。单份计划最多 2 MiB。

查看输出目录中的 case.md，包括文末的 JSON 记录。确认系统及软件版本、页数、工具数量、HTTP 请求次数、用例序号和判定可以共享。**只交接 case.md 或 case.json 其中一份**。计划、目标、原始结果、授权资料和凭证始终由客户保管。不要将原始目录打包发送。用离线纯文本编辑器审阅收到的文件。

## 客户导出复测

同一轮的两个客户端须使用同一计划。保留首轮原始文件，复测结束后在客户本机一次性导出两轮。两份 JSON 的写法如下。

```sh
node client_pack/cli.mjs retest "$D/share-2" "$D/pi.json" "$D/workbuddy.json" "$D/pi-after.json" "$D/workbuddy-after.json"
```

如果调整过服务定义，先按新目录重新生成并审核只读 v2 计划，再重新运行两个客户端。此时需要同时提供两份本机计划原件。下面使用两份 JSONL。

```sh
node client_pack/cli.mjs retest "$D/share-2" "$D/before.jsonl" "$D/after.jsonl" --plans "$D/old-plan.json" "$D/new-plan.json"
```

两个示例任选一套，每次输出须指定新目录。程序在客户本机比较各轮原始开始时间和耗时，发现两轮交叠、反序或复用首轮记录时停止。请确保本机时钟准确。

| 判断 | 处理 |
| --- | --- |
| SAME_PLAN | 完整计划摘要和协议一致。按原序号逐端比较可见性、服务判据和客户端回传判据，单列环境变化 |
| REBOUND_TASK | 两份实际计划均通过本机核对，只有 binding 发生变化。列出服务身份、协议、工具集合和定义摘要变化。分别保留两次授权。报告只描述两次观测 |
| 任务改变 | 地址、顺序、任务编号、工具、入参、判据、授权集合、时间预算等任何其他字段变化均停止配对。分别用 pack 建立独立基线 |
| 原件缺失 | 摘要不同时需要两份计划，缺一份无法确认同任务。不要替换摘要或修改原始计划 |

同一工具定义摘要也可能对应不同的业务数据、身份和时间窗口。原生登录、模型自主选择工具和服务业务事实需要独立证据。

## 运营离线核对

```sh
node client_pack/cli.mjs review client_pack/local-sample/case.md
node client_pack/cli.mjs review client_pack/local-sample/case.json --json
```

先前已收到单轮交接包时，可对照复测包里的首轮匿名指标。以下路径指运营人员本地保存的两个文件。

```sh
node client_pack/cli.mjs review after.md --baseline first.json --json
```

- `review` 读取内嵌记录，重新生成诊断。Markdown 标题、结论和表格有改动也会拒绝。两端页数、扫描次数、HTTP 计数、失败判据及版本格式由 [raw_client/compare.mjs](../raw_client/compare.mjs) 重查。
- `--baseline` 仅比对首轮可共享字段。即使字段相同，跨包的原始计划与执行身份仍由客户自行确认。不能将两份独立首轮包拼成同计划复测。
- `--json` 输出重算后的诊断，适合继续离线分析。交接原件为 case.md 或 case.json。退出 0 表示核对流程完成，也可能包含业务失败。退出 2 表示材料缺失、格式错误或无法配对。遇到缺页优先对照目录暴露设置。遇到服务侧通过、回传失败，按序号在客户本机比较结构化结果与文本块。

## 隐私与证据边界

包内没有端点、实际工具名、业务任务编号、参数、判据原文、业务值、原始计划摘要、开始时间或耗时。版本、系统架构和用例结果组合仍可能帮助识别环境。每次导出在内存生成独立随机密钥，用 HMAC-SHA256 将计划与绑定换成仅在本包内可对照的别名。binding 下名字带 Hash 的字段也是一次性别名。密钥不落盘，不接受客户提供的密钥。不同批次的别名无法直接关联。

文件附带校验和，覆盖导出的结构化内容。任何持有材料的人都能重新计算校验和，来源真实性需通过独立渠道确认。导入时仅在内存中补齐原比较器要求的时间类型占位，时间不参与复测判定，也不写入任何诊断。运营可以核对结果码及其统计，无法从匿名资料还原业务事实或证明用户已经授权。

## 离线回归

```sh
node --test client_pack/test.mjs
```

示例取自[两端已留存的本机执行记录](../raw_client/evidence/normal.jsonl)，双端共同通过两项，第三项只有 Pi 声明。测试还使用内存合成数据检查换版、顺序、环境变化和篡改拒绝，未将这些合成数据发布为实际复测结果。
