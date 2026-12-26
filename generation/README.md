# 构建服务用例

运行 `node generation/verify.mjs`，无需登录。内置的 [24 条用例](build/cases.json) 是确定性样例，由固定规则生成。覆盖八个只读工具、六种分类和四条多工具交叉核对路径，共调用 28 次。业务判据仍需人工复核。

[目录](build/catalog.json) · [来源](build/origin.json) · [结构化输入](build/response.json)

## 重新生成


需要已经通过 ChatGPT 登录的 Codex CLI。脚本仅向模型提供本地合成服务的公开定义和用例生成指令。每次生成占用订阅额度。目标目录须为新目录，数量范围为 20 至 40。

```sh
node generation/generate.mjs generation/run-02 24
node generation/verify.mjs generation/run-02
```

登录不可用时生成器报告 BLOCKED。生成期间使用临时目录、只读沙箱、临时会话并忽略用户配置。每次调用的内容可能不同，固定回归使用保留的文件。

## 编辑和复跑

复制整批文件到新目录，在 cases.json 修改提示词、预期参数或检查建议。每条用例内，expected_arguments 数组与 expected_tools 逐个对应。运行以下命令跳过与原始模型输出之间的逐字段比对，保留来源校验、去重和工具执行。

```sh
cp -R generation/build generation/review-01
node generation/verify.mjs generation/review-01 --edited
```
