# MCP Server Test CLI

Run a release check from a developer machine or CI runner with Node.js 22 or later. No packages to install. Commands below assume the repository root.

## First run

```sh
node engine/cli.mjs --demo
```

The demo launches the local arithmetic server over stdio, negotiates a protocol version, sends the initialized notification, discovers tools, calls `add(2, 3)` and looks for `5` in the response. Substitute your own server to check a real release.

```sh
node engine/cli.mjs --out release-01 https://example.org/mcp
node engine/cli.mjs --transport sse https://example.org/sse
node engine/cli.mjs --json -- node engine/demo.mjs
```

Use `--` immediately before a trusted local executable. The child runs with your permissions and inherits your environment. Use a clean account or container for unfamiliar code.

## Credentials and tool execution

Provide a scoped, short-lived bearer token through your shell or CI secret store as `MCP_TOKEN`. For private arguments set `MCP_ARGS` to a JSON object through the same store. Keep secrets out of URLs and shell history.

```sh
node engine/cli.mjs --token-env MCP_TOKEN --timeout 15000 https://example.org/mcp
node engine/cli.mjs --call add --args '{"a":2,"b":3}' --contains 5 -- node engine/demo.mjs
node engine/cli.mjs --token-env MCP_TOKEN --call lookup --args-env MCP_ARGS --contains active https://example.org/mcp
```

Discovery ends after `tools/list` unless you specify `--call`. A named tool must appear in the catalog. It runs once and can change data. Use a test tenant and review side effects before rerunning a timed-out call. The optional assertion is a case-sensitive substring match within one text block. The CLI checks the returned content shape and treats `isError: true` as failure.

Bearer tokens require HTTPS except on localhost, 127.0.0.1 or [::1]. HTTP redirects are blocked. Legacy SSE requires an endpoint event on the original origin. For a session issued over Streamable HTTP, the CLI forwards its ID and attempts a closing DELETE. A server can decline termination with HTTP 405.

## Reports and CI

- Exit 0 means every selected step passed. Exit 1 means a probe failure. Exit 2 means a usage or report file error.
- Standard output defaults to Markdown. Use `--json` for machine processing. Add `--out release-01` to create both `release-01.md` and `release-01.json`. Pick an unused prefix in an existing directory. Each file is created exclusively with mode 0600 on POSIX.
- Each step records its method, duration in milliseconds, status and a corrective action on failure. The catalog includes tool names and SHA-256 fingerprints of JSON input schemas with sorted object keys. Array order and descriptions affect the digest.
- Reports omit the endpoint, token, session ID, server metadata, raw errors, schemas, arguments and response bodies. Tool names outside the ASCII identifier set or containing the supplied bearer token appear as `[redacted]`. Review internal tool names before sharing reports.
- Default timeout is 10 seconds per step. Override with `--timeout` in milliseconds up to 120000. The limit is 8 MiB per response stream, shared across all messages on persistent stdio and legacy SSE streams. Pagination stops at 100 pages.
- The client requests MCP 2025-11-25 and accepts 2025-06-18, 2025-03-26 or 2024-11-05 as well. Scope covers discovery and an optional call. It does not implement OAuth login, server-initiated requests or full JSON Schema validation.

## Local checks

```sh
node --test engine/test/*.test.mjs tests/browser-probe.test.mjs
```

The suite uses loopback servers and subprocesses. Protocol references include the MCP [transport rules](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports), [lifecycle](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle) and [tools](https://modelcontextprotocol.io/specification/2025-11-25/server/tools).
