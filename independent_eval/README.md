# 用 TypeScript SDK 核对工具分页和返回结构

在 Node.js 22 或 24 下，从仓库根目录运行。

```sh
npm ci --prefix independent_eval --ignore-scripts --no-fund --no-audit
node --test independent_eval/test.mjs
node independent_eval/run.mjs
```

安装依赖需要访问 npm。测试调用本机 [构建服务](../acceptance/server.mjs)，仅使用[只读计划](../monitor/example/plan.json)中的合成数据。分别使用 stdio 和 Streamable HTTP 检查正常与故障模式。

- 核对初始化、两页共八个工具、参数上下限与调用错误。
- 对照 SDK 读取不同目录页前后的表现，检查构建排队数以字符串返回时，SDK 是否识别类型错误。
- 通过公开 Transport 单独发送旧版本握手请求，和 Client 默认协商分开记录。

测试中的重复性检查会在当前机器实时执行三轮。运行 `run.mjs` 时记录写入独立的 `independent_eval/runs/<UUID>/`。不同平台的表现需分别验证。若已分别从 CI 取得三轮结果，将各系统的 round-1.json 至 round-3.json 按系统放在 `independent_eval/ci/windows`、`ci/macos` 和 `ci/ubuntu`，可运行 `node independent_eval/ci/verify.mjs` 对照。仓库不附历史运行日志。
