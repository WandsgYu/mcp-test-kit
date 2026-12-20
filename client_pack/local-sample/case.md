# 客户端差异核对

客户本机记录 · macOS · 只读代理 · 固定脚本驱动真实 CLI，无模型推理。

## 首轮 · 双端通过 2 / 3

上游协议 2025-11-25。

| 客户端 | Darwin / 架构 / Node | 已读页 / 总页 | 目录工具 | 调用 | 通过 |
|---|---|---:|---:|---:|---:|
| Pi 1.10.0 | 27.3.0 / arm64 / v24.24.0 | 2 / 2 | 8 | 3 | 3 |
| WorkBuddy Code CLI 2.191.3 | 27.3.0 / arm64 / v24.24.0 | 1 / 2 | 8 | 2 | 2 |

| 序号 | Pi 服务 | Pi 回传 | WorkBuddy 服务 | WorkBuddy 回传 |
|---:|---|---|---|---|
| 1 | OK | OK | OK | OK |
| 2 | OK | OK | OK | OK |
| 3 | OK | OK | 未调用 | 工具不可见 |

- 用例 3 · 仅一端声明工具，核对读取页数、名称和工具暴露方式。

## 证据范围

括号内为本机计划从 1 开始的失败判据序号。工具不可见时缺少实际调用和返回证据。

本包记录客户导出的判定及版本。未附目标、计划原文、工具名称、参数、业务值、原始时间和授权材料。客户需保留这些材料以便内部复核。运营可重算判定差异，执行来源、授权和业务事实仍需独立核实。

## 供离线导入的匿名记录

```json
{
  "format": "mcp-client-pack/1",
  "rounds": [
    {
      "planRef": "544bd11610771d31bcb19e95e5ada7c6ea3a6973769a2f9f082b2104943fa7eb",
      "protocol": "2025-11-25",
      "binding": null,
      "clients": [
        {
          "client": "pi",
          "version": "1.10.0",
          "node": "v24.24.0",
          "arch": "arm64",
          "release": "27.3.0",
          "clientPages": 2,
          "tools": 8,
          "requests": 13,
          "scanPages": [
            2,
            2,
            2,
            2
          ],
          "sessionCloseWarning": false,
          "results": [
            {
              "visible": true,
              "code": "OK",
              "server": {
                "code": "OK",
                "failed": []
              },
              "client": {
                "code": "OK",
                "failed": []
              },
              "source": "structuredContent"
            },
            {
              "visible": true,
              "code": "OK",
              "server": {
                "code": "OK",
                "failed": []
              },
              "client": {
                "code": "OK",
                "failed": []
              },
              "source": "structuredContent"
            },
            {
              "visible": true,
              "code": "OK",
              "server": {
                "code": "OK",
                "failed": []
              },
              "client": {
                "code": "OK",
                "failed": []
              },
              "source": "structuredContent"
            }
          ]
        },
        {
          "client": "workbuddy",
          "version": "2.191.3",
          "node": "v24.24.0",
          "arch": "arm64",
          "release": "27.3.0",
          "clientPages": 1,
          "tools": 8,
          "requests": 10,
          "scanPages": [
            2,
            2,
            2
          ],
          "sessionCloseWarning": false,
          "results": [
            {
              "visible": true,
              "code": "OK",
              "server": {
                "code": "OK",
                "failed": []
              },
              "client": {
                "code": "OK",
                "failed": []
              },
              "source": "structuredContent"
            },
            {
              "visible": true,
              "code": "OK",
              "server": {
                "code": "OK",
                "failed": []
              },
              "client": {
                "code": "OK",
                "failed": []
              },
              "source": "structuredContent"
            },
            {
              "visible": false,
              "code": "NOT_VISIBLE"
            }
          ]
        }
      ]
    }
  ],
  "checksum": "89c6a8e73d3ff6d997821af6b5f108fd8e3732a7f2b8573e87498b395fba427a"
}
```
