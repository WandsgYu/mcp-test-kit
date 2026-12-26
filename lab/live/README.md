# 从云端检查演示构建服务

手动运行公开仓库的 Live synthetic acceptance 工作流。每个系统分别启动 Codex CLI app-server、Claude Code（固定模型输出）与 Python MCP SDK，再通过本机转发器连接 https://mcpservertest.com/mcp 。按[八个只读用例](../../service/build.json)核对合成构建指标。

把同一轮工作流的九份产物解压到一个目录，保留原文件名。运行 `python3 lab/live/collect.py 产物目录 运行编号` 汇总本次结果。保留失败项，客户端启动、连接和实际调用分别核对。当前用例需要独立实测，旧版记录不能作为新版通过依据。
