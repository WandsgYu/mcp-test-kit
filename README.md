# MCP Server Test

[在线测试台](https://mcpservertest.com) · [Report an issue](https://github.com/WandsgYu/mcp-test-kit/issues)

A free, browser-side Streamable HTTP diagnostic for MCP developers. Requests go directly to the endpoint you choose. Use a temporary test credential. Keep tokens, private endpoints and customer data out of public issues.

网页直连目标服务。浏览器需要目标服务允许跨域请求，并通过 Access-Control-Expose-Headers 暴露 Mcp-Session-Id。内网和 stdio 服务请使用本地 CLI。

## Local preview

Run `python3 -m http.server 8080 --bind 127.0.0.1` in this directory.
