# 在 GitHub Actions 复测已审批的 MCP 计划

在 [网页测试台](https://mcpservertest.com/test/) 导出 version 2 计划。审核端点、工具、参数和预期后，把计划、批准的服务地址及计划摘要分别交给受保护的 GitHub Environment。工作流仅允许从默认分支手动触发。运行时以临时凭证访问批准的服务，Job Summary 只输出状态及通过、失败、受阻、执行异常、业务调用的计数。

## 审核和摘要

在自己的电脑上用 Node.js 22 或以上运行。命令只做本地检查，不联网。

```sh
node github_action/run.mjs digest /path/to/approved-plan.json
```

输出与业务报告 `planHash` 一致，是对排序后的 JSON 对象计算的 SHA-256。缩进、换行和对象属性顺序不影响摘要。计划需具备完整 v2 绑定、精确的只读工具列表、1 至 3 个用例及最长 60 秒总预算。端点须为规范化的 HTTPS 域名地址，禁止嵌入认证信息、查询参数、片段、IP 字面量和本地域名。

## 在客户仓库使用

1. 建立仅允许受保护默认分支部署的 Environment，例如 `mcp-readonly`，开启人工审批。保护默认分支以及工作流文件。审批前检查运行所选提交、完整工具计划、目标和权限。
2. 在该 Environment 设置三个独立 Secret。`MCP_APPROVED_PLAN` 保存已审核的小型合成测试计划 JSON，`MCP_APPROVED_ENDPOINT` 保存从服务负责人独立确认的完整地址，`MCP_TEST_BEARER` 保存仅对测试租户有效的短期只读凭证。不要把生产数据或凭证写入计划。把本地计算的摘要存入 Environment 变量 `MCP_APPROVED_PLAN_HASH`。运行时不会从工作区动态计算并批准一个新摘要。
3. 将下方模板放到客户仓库的 `.github/workflows/mcp-readonly.yml`。模板固定到[本次三系统实测提交](https://github.com/WandsgYu/mcp-test-kit/commit/d833afbccdb246d5eb4e3fdfd2f682b485c98b4e)，升级前请重新审核。不要将工作流输入或 PR 数据用作地址、摘要、指令或 action 版本。

```yaml
name: Approved MCP read-only checks
on:
  workflow_dispatch:
permissions: {}
jobs:
  mcp:
    if: github.event_name == 'workflow_dispatch' && github.ref == format('refs/heads/{0}', github.event.repository.default_branch)
    environment: mcp-readonly
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - name: Materialize the approved plan
        shell: bash
        env:
          APPROVED_JSON: ${{ secrets.MCP_APPROVED_PLAN }}
        run: |
          node -e 'require("node:fs").writeFileSync("approved.json", process.env.APPROVED_JSON, {mode:0o600, flag:"wx"})'
      - name: Run read-only checks
        id: mcp
        uses: WandsgYu/mcp-test-kit@d833afbccdb246d5eb4e3fdfd2f682b485c98b4e
        with:
          plan: approved.json
          allowed-endpoint: ${{ secrets.MCP_APPROVED_ENDPOINT }}
          plan-sha256: ${{ vars.MCP_APPROVED_PLAN_HASH }}
          auth: bearer
        env:
          MCP_TEST_BEARER: ${{ secrets.MCP_TEST_BEARER }}
      - name: Remove temporary plan
        if: always()
        shell: bash
        run: node -e 'require("node:fs").rmSync("approved.json",{force:true})'
```

也可在 `windows-latest` 和 `macos-latest` 使用同一模板，需要有 Bash 和 Node.js 22+。无认证的合成服务使用 `auth: none`，删除步骤中的 `MCP_TEST_BEARER`。认证模式与凭证不匹配时停止。已有工作区内的受控计划可直接设置 `plan` 为相对路径，使用正斜线且各路径段仅含 ASCII 字母、数字、点、下划线、连字符。禁止符号链接及父目录跳转。

## 执行与数据边界

- 入口检查 GitHub 事件和默认分支，只允许 `workflow_dispatch`。拒绝 PR、PR target、标签、其他分支。守护条件从工作流之外无法保护已被篡改的工作流本身，因此要单独控制 Environment 部署分支和审批权限。请使用新的托管运行器，避免此前步骤执行未审核的代码。
- Action 在首次网络请求前读取一次计划，核对精确地址和摘要。调用与 `mcptest run` 相同的 `universal/runner.mjs`，完成分页目录预检后才发出业务请求，阻止重定向。测试凭证只通过环境变量传递。网络请求会将授权凭证和工具参数发送至批准的服务。
- 机器结果仅在进程内处理。Action 不创建原始报告、上传工件、发送邮件或调用模型。GitHub 托管工作流本身可接触配置的 Secret 和工作区计划，摘要及计数在 Actions 页面可见。请让私有地址始终通过 Secret 传入，以利用运行器日志掩码。
- `status` 为 PASS、FAIL、INCOMPLETE 或 REFUSED。数字输出为 `passed`、`failed`、`blocked`、`errors`、`calls`。拒绝阶段没有计数输出。仅 PASS 使 Action 成功。排查失败时在私有环境中用相同计划重新运行 CLI，勿上传原始结果。

## 公开合成演练与维护

将本目录完整保留在工具库，复制 [action.yml](action.yml) 到仓库根目录，复制 [smoke.yml](smoke.yml) 到 `.github/workflows/approved-plan.yml`。保留 `monitor/example/plan.json`、`engine/` 和 `universal/`。公开演练只允许 `WandsgYu/mcp-test-kit` 的公开 main 分支手动执行。三系统矩阵按触发提交精确取回公开代码，使用本地 action，无私有凭证。批准地址在 [smoke-endpoint.txt](smoke-endpoint.txt)，独立摘要固定在工作流中。

```sh
node --test github_action/test.mjs
node github_action/run.mjs digest monitor/example/plan.json
```

本机测试把验证后的测试请求转给真实的回环 HTTP 合成进程，不向公网发送测试数据。测试覆盖匿名和 Bearer、端点与摘要篡改、分支和事件限制、目录变更、断言失败与输出脱敏。

[实测工作流](https://github.com/WandsgYu/mcp-test-kit/actions/runs/50686877148)在 Windows、macOS 与 Ubuntu 各执行三项。三台运行机全部返回 PASS。
