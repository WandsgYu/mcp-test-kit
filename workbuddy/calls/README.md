# 工具总少一半？先查第二次 tools/list

本地铜市场服务有八个工具。腾讯 WorkBuddy Code CLI 2.191.3 在 macOS 上能查铜价，却看不到历史价格。把两页对调后，历史价格能查了，铜价反而消失。把八个工具放进一页，八项查询都能完成。

### 用同一套工具做三次对照

[原始记录](macos-arm64.jsonl) · 2026-12-21 · macOS arm64 · stdio 与 Streamable HTTP 分别启动干净会话。每组分母是服务提供的八个工具，分子是 CLI 向脚本模型声明、实际调用并返回符合断言的工具数。

| 目录顺序 | stdio | HTTP | 可用工具 |
| --- | --- | --- | --- |
| 前四项在首页 | 4/8 | 4/8 | 价格、库存、发运、到货 |
| 后四项在首页 | 4/8 | 4/8 | 搜索、元数据、净入库、历史价格 |
| 八项同页 | 8/8 | 8/8 | 全部 |

六个会话共完成 32 次业务调用。每次分页实验，服务端只收到一个 tools/list。首页回复带有 nextCursor，日志中没有带 cursor 的下一次请求。换页后，缺失的是另一批工具。八个工具都能在首页工作。

### 给发布者的建议

在服务端同时记录工具列表请求次数、是否附带游标、每页工具数量，并对照客户端声明给模型的工具名。若目录较小，可用单页作为兼容选项。大目录可以按业务场景拆分，保留现有分页接口。发版回归应至少各调用一次首尾工具。

### 复现实验

本次安装 [腾讯 WorkBuddy Code CLI](https://www.codebuddy.cn/docs/cli/overview)，安装包名为 [@tencent-ai/codebuddy-code](https://www.codebuddy.cn/docs/cli/installation)。办公桌面版和其他客户端版本需各自采证。

1. 在 Mac 上准备 Node 24 和 npm。Node 可执行文件和系统临时目录均需位于 /Users 之外。在仓库根目录执行 `node workbuddy/calls/check.mjs`。
2. 脚本在临时目录使用锁文件安装 CLI，跳过安装脚本与可选依赖。安装需要 npm 网络访问。每组 CLI 使用独立 HOME、空项目、单独 MCP 配置。macOS sandbox-exec 限制其网络为本机回环，并禁止读写 /Users。按[环境变量文档](https://www.codebuddy.cn/docs/cli/env-vars)设置 DISABLE_TELEMETRY=1。
3. 按[身份与访问说明](https://www.codebuddy.cn/docs/cli/iam)与[模型配置](https://www.codebuddy.cn/docs/cli/models)，将临时 models.json 指向本机 Chat Completions 兼容脚本。脚本仅按顺序请求 CLI 已声明的合成工具，逐条核对[业务断言](../../service/copper.json)。全程不登录，不调用在线模型，未评估自主规划能力。
4. [执行器](check.mjs) 使用[非交互模式](https://www.codebuddy.cn/docs/cli/headless)并用 [NoDefer](https://www.codebuddy.cn/docs/cli/mcp) 显式声明 lab 组工具。合成服务从[仓库源码](../../acceptance/server.mjs)生成临时副本，添加请求日志，并对照反转顺序与合并页面。原始文件保持不变。
5. 检查六行 JSONL 中的 declared、events、calls 和 missing。终态 success 表示 CLI 正常结束，业务覆盖率以 coverage 为准。脚本断言当前版本的实测行为；升级后若出现新的游标请求，应比较新旧记录并更新基线。

[手动工作流模板](ci.yml) 供公开仓库审核后放入 .github/workflows。覆盖标准 macOS、Ubuntu、Windows 托管环境。Windows 与 Linux 入口检查 [GitHub 托管环境变量](https://docs.github.com/en/actions/reference/workflows-and-actions/variables)，只在临时托管机运行。macOS 原有系统沙盒继续生效。每台机器独立安装锁定版本，CLI 子进程仅接收指定的临时路径、系统运行参数与禁用遥测、自动更新和跨模型调度的设置。模型、夹具仅监听 127.0.0.1。Linux 和 Windows 未限制操作系统外联。每组保存筛选后的合成记录，不上传原始会话；断言失败后继续下一组并返回非零状态。

### 三系统复现

[工作流 50685183331](https://github.com/WandsgYu/mcp-test-kit/actions/runs/50685183331) · [18 组完整实验](matrix.jsonl)

2026-12-21，Windows、macOS、Ubuntu 各运行两种传输与三种目录顺序。十二个分页会话各调用四个工具，六个单页会话各调用八个，共 96 次业务调用。每个会话均只请求一次 tools/list。检查点包括模型接口收到的可用工具列表、发往服务的工具调用、工具结果回传和断言。脚本提供模型指令。CI 成功代表该版本的行为与这套对照实验相符。
