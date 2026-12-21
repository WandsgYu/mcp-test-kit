# Eight tools, ten client builds

[First run](https://github.com/WandsgYu/mcp-test-kit/actions/runs/50710252198) · [Filter and installation controls](https://github.com/WandsgYu/mcp-test-kit/actions/runs/50711092927) · [Field notes](https://mcpservertest.com/en/reports/client-versions/)

Run `node release_lab/verify.mjs` from the kit root to check all 126 attempts. Each experiment starts an independent CLI session against a local HTTP catalog. A deterministic model endpoint records the first request and returns an acknowledgement. The server logs requested page indices. An empty page has a valid next cursor. No business calls are expected or allowed.

| Client | Configuration | [8] | [4,4] | [4,0,4] |
|---|---|---:|---:|---:|
| Pi 0.85.0 | pattern, no list request | 0 | 0 | 0 |
| Pi 1.0.0 | pattern | 0 | 0 | 0 |
| Pi 1.0.0 | exact or auto | 8 | 8 | 8 |
| Pi 1.5.0, 1.8.0, 1.10.0 | pattern | 8 | 8 | 8 |
| WorkBuddy Code CLI 2.143.1, 2.161.1 | two requests for page one | 8 | 4 | 4 |
| WorkBuddy Code CLI 2.179.2, 2.188.1, 2.191.3 | one request for page one | 8 | 4 | 4 |

Counts are matching declarations in the model request. All three hosted systems agree. Pi pattern passes the literal string `mcp__lab__*` through --tools. Exact enumerates all eight names. Auto omits --tools. WorkBuddy uses WaitForMcpServers and NoDefer throughout. See run.mjs for full arguments and the sibling lockfiles for versions.

Nine initial WorkBuddy 2.161.1 processes exited before discovery when optional dependencies were omitted. Results in the table use the separate installation with optional packages included. The first JSONL retains all nine exits. Group names are identifiers for pinned pairs. Run times and system versions appear in each row.
