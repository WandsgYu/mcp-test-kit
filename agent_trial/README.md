# 用真实终端测试自然语言提问

> 当前示例使用软件构建数据。历史版本的客户端及模型统计仅对应当时的测试环境，不能据此判定当前示例通过。


[测试判据与指令](design.md)

在 macOS 的 Pi 1.10.0 或 WorkBuddy Code CLI 2.191.3 中启动全新会话。CLI 请求模型时，本机转接器注入问卷中的问题和统一指令，保留实际传入的 MCP 工具声明。模型自行选工具和参数。仅放行一个与该题批准计划精确匹配的调用。客户端负责执行和回传，模型再根据实际工具消息作答。第二轮不提供工具。只保存终端与模型一致的最终文本。

## 快速使用

准备 Node 24、系统 sandbox-exec、[固定客户端](../client_lab/PAGES.md)和可信的本机 Chat Completions 模型服务。模型要支持函数调用，端口值与名称以本机实际配置为准。模型地址固定为 127.0.0.1。请确认本机服务只用本地权重，关闭外部转发和留存。此命令适用于获授权的公开合成样本。问题、工具定义、参数和结果将发给本机模型。它不接收远端令牌。

先在仓库根目录运行 `node --test agent_trial/test.mjs`，使用合成数据验证授权、分页和结果比较。以下命令仅用于经授权且与计划匹配的在线环境。运行前请确认端点当前可用。

```sh
npm ci --prefix client_lab --omit=optional --ignore-scripts --no-audit --no-fund
node mcptest.mjs trial workbuddy selection/example/snapshot.json monitor/example/plan.json selection/example/questions.json \
  --endpoint https://mcpservertest.com/mcp --model qwen-local --port 9166 \
  --authorize-read-only --allow-local-model --public-fixtures \
  --max-calls 3 --max-posts 24 --save-answers --out two-pages
```

换新目录再跑一次，添加 `--merge-pages`，客户端将收到同一批工具的单页目录。两次的 report.json 可用本目录的 compare.mjs 对照。默认省略最终回答，添加 `--save-answers` 会把回答写进本地文件。发布前请审查实际内容。

## 换成自己的服务

1. 用 inspect 生成快照，准备同一地址的只读 v2 计划。每题只允许一个工具和完整参数。工具必须声明只读，数量最多 128，名称使用字母、数字、下划线和连字符，最长 54 字符。一个计划最多 30 题。
2. `node mcptest.mjs route prepare SNAPSHOT PLAN --out QUESTIONS.json` 创建问卷。填写每条 text，保留顺序、标识和绑定。用同一份问卷测试两种客户端或分页。上游定义变化时先重新审核计划和问卷。
3. 每题单独启动客户端，budgetMs 按题计时。max-calls 等于题数，每题最多两次模型请求。max-posts 为全批上游 POST 上限。若每次发现需要 p 页，每题成功路径共 3 + 2p 次 POST。若服务启用会话，清理还会发出 DELETE。中断后的新一批应使用新目录并重新确认额度。
4. 退出码 0 表示每题均有工具执行证据，2 表示存在未匹配、未作答或断言问题，1 表示命令错误或中断。EVIDENCE 要求精确调用、服务与客户端判据通过、终端返回模型回答。回答本身仍需核对业务语义。NOT_VISIBLE 表示首轮缺少所需工具。NO_CALL 表示模型返回文字，未提出调用。WRONG_TOOL 和 WRONG_ARGUMENTS 分别代表工具或参数与授权不符。proposed 使用清单序号，从 1 开始。
