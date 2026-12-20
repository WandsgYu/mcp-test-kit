# Integer handling across three operating systems

[GitHub Actions run 50679449847](https://github.com/WandsgYu/mcp-test-kit/actions/runs/50679449847) · [18 observations](50679449847.jsonl) · [Reproduction](../ci/README.md)

Each cell shows the type received by the server for `sum("19", 23)` and the response. Both stdio and Streamable HTTP produced the same outcome within every cell. With numeric inputs, every run returned 42.

| Driver | Windows | macOS | Ubuntu |
|---|---|---|---|
| Claude Code 2.1.353, scripted Messages API | number → 42 | number → 42 | number → 42 |
| Codex CLI 0.179.0, app-server direct | string → isError | string → isError | string → isError |
| Python MCP SDK 1.30.0 | string → isError | string → isError | string → isError |

For identifiers with leading zeros use a string schema. For calculations specify numeric inputs and verify the server receives numbers. Include both representations in regression tests.

The [first run](https://github.com/WandsgYu/mcp-test-kit/actions/runs/50679184520) had three runner failures. We resolved executable paths before changing directories and adjusted process I/O and timeouts before rerunning the entire matrix.
