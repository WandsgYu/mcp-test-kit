# WorkBuddy Code CLI 三系统发现检查

[工作流](../../.github/workflows/workbuddy.yml) 仅在公开仓库中手动触发。每个标准 GitHub 托管环境运行两个独立用例，分别记录 stdio 和 Streamable HTTP 的健康检查。工具调用、模型会话和办公桌面应用均未包含在这项实验中。

1. 在 Actions 里选择 **WorkBuddy Code CLI discovery**，对已审核的版本运行一次。
2. 读取每个系统名下的两行 JSON 或下载 workbuddy-code 对应制品，保留期七天。
3. 检查两个 transport、CLI 版本、fixtureSha256、connected 和 events。期望 CLI 返回 Connected，服务端依次收到 initialize、notifications/initialized、tools/list。与本机记录对比时，Windows checkout 的行尾格式可能影响源码摘要。

每组使用新的临时 HOME、工作目录和 MCP 配置，子进程只获得必要的运行环境。CLI 包由上级锁文件固定，关闭安装脚本与可选依赖。HTTP 服务仅监听 127.0.0.1。失败时保留出错阶段和错误码，继续另一传输，最后以非零状态退出。安装阶段失败时查阅 Actions 日志。CI 依靠短生命周期的托管环境隔离，日常 Mac 使用原有 [沙盒实验](../README.md)。
