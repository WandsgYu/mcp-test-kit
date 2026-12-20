# 跨平台兼容性回归

在 GitHub Actions 中选择 Client compatibility，手动运行。流程只在公开仓库的标准 runner 上执行。每个平台分别运行三项任务，每项覆盖 stdio 和 Streamable HTTP。九个任务独立执行，某个客户端失败时，其他任务继续。

| 调用入口 | 固定版本 | 驱动方式 |
| --- | --- | --- |
| Python MCP SDK | 1.30.0 | ClientSession |
| Codex CLI | 0.179.0 | app-server 直调 |
| Claude Code | 2.1.353 | 本地脚本返回固定工具指令 |

测试服务、断言和结果字段见[实验说明](../README.md)。每个任务上传一份成功完成用例的 JSONL，保存七天。失败时检查任务状态与记录条数，完整运行应有九个文件、十八行数据。只上传指定文件，排除临时配置、密钥和控制台日志。

## 本地复跑

在独立工作目录中执行，脚本会替换当前目录下同名的 evidence 文件。需要 Node 24 和 Python 3.12。

```sh
python -m pip install --only-binary=:all: mcp==1.30.0
python lab/ci/check.py sdk
python lab/ci/check.py codex
python lab/ci/check.py claude
```

原生 CLI 从 npm 下载到临时目录。脚本使用 [binaries.json](binaries.json) 中的 SHA-512 校验包，只复制目标程序，不运行 npm 安装脚本。升级时应同步更新版本、下载地址和校验值，并复查参数转换断言。
