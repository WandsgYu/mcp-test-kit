# 离线交接与 Schema 回放

适合内网 MCP 服务的版本评审。客户在自己的电脑上读取两份工具清单，交付匿名结构。服务人员在隔离环境里用标准输入输出重放工具发现，给出变更路径。客户在本地把报告中的别名换回业务名称。打包、回放和还原均在本地完成，Node.js 22+ 即可。

## 客户端打包

已有两次成功的 `engine/cli.mjs inspect` JSON 输出时，直接执行最后一条命令。在仓库根目录用合成铜市场复现整个流程，可执行以下三条命令。示例命令均使用新文件名。

```sh
node engine/cli.mjs inspect --out previous -- node acceptance/server.mjs
node engine/cli.mjs inspect --out current -- node acceptance/server.mjs --faulty
node onboarding/cli.mjs pack previous.json current.json handoff-01
```

| 文件 | 用途 | 保管方式 |
| --- | --- | --- |
| handoff-01/share/catalog.json | 匿名 Schema 与变更明细 | 审查后可交接 |
| handoff-01/share/changes.md | 变更摘要与别名路径 | 审查后可交接 |
| handoff-01/private/names.json | 真实名称对照表和字符串枚举的本地摘要 | 仅客户持有 |
| previous.* 与 current.* | 原始快照、报告和建议 | 仅客户持有 |

**只发送已审查的 share 目录。** 不要打包上级目录。工具数量、层级、字段复用关系和数值上下限也可能涉及业务机密。接收方无需凭证或业务地址。本工具没有上传功能。

同一批的两个版本共享一套别名。下一次迭代沿用上一批对照表，可在新增工具后保持编号稳定。不同项目请分别建立对照表。

```sh
node onboarding/cli.mjs pack current.json next.json handoff-02 handoff-01/private/names.json
```

## 服务端离线回放

将收到的 catalog.json 放在独立目录。先重新校验并生成报告，再让本地客户端连接模拟服务。下面两条 inspect 命令分别回放变更前和变更后的定义。

```sh
node onboarding/cli.mjs report handoff-01/share/catalog.json review.md
node engine/cli.mjs inspect --out simulated-before -- node onboarding/cli.mjs replay handoff-01/share/catalog.json before
node engine/cli.mjs inspect --out simulated-after -- node onboarding/cli.mjs replay handoff-01/share/catalog.json after
```

回放服务支持 initialize、ping 和 tools/list 分页。serverInfo 标明 offline-schema-replay。工具说明统一替换成回放提示。tools/call 固定返回 isError，禁止执行。报告仅讨论保留的契约结构。用回放服务得到的发现时延、协商版本和分页方式属于模拟环境。合成铜市场的故障版更改了描述与运行结果，保留的 Schema 相同，因此这个例子报告零项结构变化。

服务人员可以在 review.md 末尾补充人工分析。保留前三行和完整别名，例如 `tools.t_000001.inputSchema.properties.f_000003`。只交付纯文本，说明哪些检查使用匿名回放。

## 客户还原

```sh
node onboarding/cli.mjs restore handoff-01/private/names.json review.md private-review.md
```

还原结果包含业务名称，仅在客户环境内查看。工具、字段和定义名称恢复为 JSON 引号包裹的文本。字符串枚举仍以别名显示。Bundle 编号用于匹配匿名结构，结构完全相同的不同项目可能具有相同编号，请按项目分别保管。阅读外部 Markdown 前关闭富文本自动预览。

## 投影范围

- 保留工具输入和输出 Schema 中的类型、必填关系、嵌套对象、数组、数值与长度约束、组合条件、常用依赖及指向顶层定义的简单内部引用。工具、字段、定义和字符串枚举分别使用 t、f、d、v 前缀。
- 删除服务器标识、真实名称、资源、提示词、说明、示例、默认值、URL、外部引用、原始摘要与计时。字符串枚举替换后的长度会变化，不能直接用作业务测试参数。
- 正则表达式、格式、自定义扩展、复杂引用和含数值或复合值的枚举等计入省略约束。变更数量只统计保留的结构，比较规则由 engine/diff.mjs 提供。
- 单个输入或输出文件上限 16 MiB，Schema 深度上限 64。回放包在加载前按允许字段重建并核对差异。输出目录使用 0700，文件使用 0600，已有目标不会被覆盖。

## 自测

```sh
node --test onboarding/test.mjs
```

用例检查敏感文本过滤、稳定别名、拒绝篡改、双向交接、分页和拒绝工具调用，并实际启动两版合成服务，采集清单后再次 inspect 两个离线回放版本。
