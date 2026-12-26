# 构建服务的客户端回归

[固定计划](../monitor/example/plan.json)包含三个只读检查，分别校验平均耗时的单位、排队任务数、三天的历史记录条数。Pi 1.10.0 和 WorkBuddy Code CLI 2.191.3 各对比两种目录布局，即两页各四个工具，以及合并后的一页八个工具。指令由本机脚本提供，不评估模型自主选取工具的能力。

## 无需安装客户端的核验

在仓库根目录执行。第一条命令运行评分单元测试，第二条通过标准输入输出调用本机构建服务。两条命令均不提供真实客户端兼容性结论。

```sh
node --test runner_ci/test.mjs
node runner_ci/verify.mjs
```

## 在本机运行两个客户端

需要 macOS、APFS、sandbox-exec，以及安装在 /Users 之外的 Node.js 24。安装依赖时需联网。开启新测试时更换输出文件名。

```sh
npm ci --prefix client_lab --omit=optional --ignore-scripts --no-audit --no-fund
node runner_ci/rehearse.mjs > local-run.jsonl
node runner_ci/verify.mjs local-run.jsonl
```

## 从 GitHub Actions 复核

在公开仓库手动运行 [Public build client regression](workflow.yml)。Windows、macOS 和 Ubuntu 各自生成一份 result.jsonl。下载对应产物后，将文件路径传给验证器。每份应包含四条记录，按客户端和布局分别核对。

ALL_PASS 表示该组检查全部通过。KNOWN_PAGE_GAP 表示 WorkBuddy 在两页布局下没有发现历史工具，只有两项通过。REGRESSION 或缺少记录都不能判定为通过。
