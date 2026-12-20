# 合成铜市场验收

Node.js 22 及以上版本可运行。所有命令从项目根目录执行。测试只访问仓库自带的八个只读工具，子进程使用空环境，不需要模型、账号或企业数据。

```sh
node acceptance/run.mjs compare
node --test acceptance/acceptance.test.mjs
```

`compare` 启动三个独立的 stdio 子进程。第一轮执行正常基线，第二轮打开故障开关，第三轮关掉开关并重跑整套用例。命令检查检出结果、正常轮次的误报、运行 ID、用例和服务代码摘要，再从每份记录重建报告。比较通过时退出码为 0。也可单独执行 `normal` 或 `faulty`，单轮报告出现问题时返回 1。

每次运行在 `acceptance/runs/<UUID>/` 保存独立记录。查看第一轮的 `comparison.json` 可定位另外两轮。运行 `node acceptance/run.mjs report <UUID>` 校验记录和事件摘要，重新生成 `report.json`、`report.md` 和 `Fix.md`。原始记录保留各轮实际时间及调用数据。摘要用于检查意外变更。运行目录已加入 Git 忽略清单。

## 验收口径

[十条用例](cases.json) 的预期来自人工指定的合成样本。每案一次调用，调用预算 650 ms，初始化和分页每步 3 秒。明确的非法参数用例以收到预期错误码为通过条件。八项工具均在两页目录中完成发现。协议规则使用固定 Demo 版本 2025-11-25，Schema 子集覆盖对象、数组、基础类型、枚举、上下界、字符串最短长度、必填字段和额外属性。名称格式属于建议项。

| 工具 | 注入改动 | 判据 |
|---|---|---|
| get_price | 单位改为元/千克 | 单位等于元/吨 |
| get_inventory | 数值转字符串 | 返回值符合数值 Schema |
| get_shipment | 发运快照异常 | isError 未置真 |
| get_arrival | 等待 1,800 ms | 请求在 650 ms 内返回 |
| get_indicator_history | 丢弃首日 | 三天数据长度、日期和价格匹配 |
| get_indicator_metadata | 描述缩为三个字 | 描述短于 12 字符触发设计提示 |

故障按工具和类别配对计数。同一库存错误会影响业务用例和协议结构检查，合并为一项。超时用例放在最后，避免迟到响应干扰下一次调用。故障模式下的返回异常由测试开关引入，第三轮验证关闭开关后的恢复。静态规则另检查命名、重复描述、参数说明、整数范围和日期来源字段。设计提示独立于协议结果。

最近的合成样本见[三轮对比](examples/comparison.json)、[故障报告](examples/report.md)、[机器报告](examples/report.json)、[事件](examples/events.jsonl)和[修复任务](examples/Fix.md)。本目录记录直接调用的结果。样本中包含完整合成入参与结果，请将客户凭证和真实业务数据留在独立环境。

## 接入客户端

```sh
node acceptance/server.mjs
node acceptance/server.mjs --port 3001
node engine/cli.mjs --call get_price --contains 72150 http://127.0.0.1:3001/mcp
```

第一行是 stdio 客户端启动命令。第二行启动回环 HTTP 服务，第三行在另一终端调用。任一种服务加 `--faulty` 开启故障模式。HTTP 允许无 Origin 的命令行客户端及项目域名的 HTTPS 网页。使用其他来源的浏览器请求返回 403。
