# 从云端运行真实客户端

公开合成目标为 https://mcpservertest.com/mcp 。每个系统分别启动 Codex CLI 0.179.0 app-server、Claude Code 2.1.353（固定模型输出）、Python MCP SDK 1.30.0。客户端通过本机受限转发器调用真实 HTTPS 服务，服务返回两页共八个工具。每组按[同一用例](../../service/copper.json)运行一次。

| 执行记录 | 完整通过 | 说明 |
|---|---:|---|
| [首次](https://github.com/WandsgYu/mcp-test-kit/actions/runs/50681689858) · [数据](50681689858.json) | 6/9 | 两组出现 HTTP 502，反向代理日志同时记录两次连接拒绝。系统自动更新期间服务多次停止再启动。另有一组传输错误 |
| [二次](https://github.com/WandsgYu/mcp-test-kit/actions/runs/50682605213) · [数据](50682605213.json) | 8/9 | Windows Codex 临时插件目录被锁定，未产出完整报告 |
| [三次](https://github.com/WandsgYu/mcp-test-kit/actions/runs/50683038664) · [数据](50683038664.json) | 9/9 | 系统更新完成，关闭测试进程的插件加载，Windows 清理时处理延迟释放。72 项业务检查全部通过 |

第三次测得 macOS 每个任务 43–46 秒，Windows、Ubuntu 为 10–14 秒。时间包含客户端启动、代理、网络、分页发现和八次调用。要比较系统性能，还需要控制运行区域和网络条件。

在公开仓库运行 Live synthetic acceptance 后，下载本次的九份 Actions artifact 到同一目录，用 python3 lab/live/collect.py 传入该目录和运行编号。脚本只读取固定矩阵文件名，保留失败记录，已有文件不会覆盖。
