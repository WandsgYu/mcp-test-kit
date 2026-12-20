# WorkBuddy Code CLI 的 MCP 健康检查

2026-12-21 05:21 北京时间，macOS 27.3 arm64，Node.js 24.24.0。腾讯 [CLI 参考](https://www.codebuddy.cn/docs/cli/reference) 使用 WorkBuddy Code CLI 名称，[安装文档](https://www.codebuddy.cn/docs/cli/installation) 使用 CodeBuddy Code 名称。此次安装的 npm 包是 `@tencent-ai/codebuddy-code@2.191.3`，实际运行命令为 `codebuddy mcp list`。办公桌面版 WorkBuddy 5.11.3 单独记录。

| 传输 | CLI 返回状态 | 夹具捕获的请求与通知 | 协商版本 |
| --- | --- | --- | --- |
| stdio | Connected | initialize → notifications/initialized → tools/list | 2025-11-25 |
| Streamable HTTP | Connected | initialize → notifications/initialized → tools/list | 2025-11-25 |

[本机运行记录](macos-arm64.jsonl) 保留实际事件顺序、服务端记录的版本、客户端名称、时间与夹具摘要。测试没有触发工具调用、模型对话或登录。CLI 健康检查显示连接状态，工具名没有随状态一起输出。

## 重跑

在 Mac 上使用 Node.js 24、npm 和系统自带的 sandbox-exec。Node 可执行文件与临时目录需位于 /Users 之外。仓库可在用户目录下。首次下载和解包需要数百 MB 临时空间。

```sh
node workbuddy/check.mjs
```

[脚本](check.mjs) 把锁文件和 [合成夹具](../lab/fixture.mjs) 复制到新建临时目录。npm ci 只安装固定依赖，省略可选包并关闭安装脚本。包安装需要联网。CLI 在空白 HOME 和单独项目中运行，使用临时 .codebuddy/.mcp.json。沙盒禁止读取 /Users，阻止外部网络连接，仅放行本机回环 TCP。运行结束关闭临时服务并移除临时目录。

[官方 MCP 管理文档](https://www.codebuddy.cn/docs/cli/mcp) 提供 mcp add、list 和 get。初次探索用 add 注册两个服务，list 和 get 均显示 Connected。正式采样直接写入临时配置，避免多条管理命令产生重复握手。标准输出应有两行 JSON，任一断言失败即退出非零。

## 复现时容易误判的两点

- 初版沙盒禁止所有监听，CLI 在执行管理命令时返回 `listen EPERM: operation not permitted 127.0.0.1`。允许回环监听后两条传输同时恢复。测试机应保留本机监听能力。
- 夹具记录的 clientInfo.name 为配置键 labstdio 和 labhttp。识别客户端请同时保留启动命令和实际版本号，避免用握手中的名称直接统计客户端品牌。
