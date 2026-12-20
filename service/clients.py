"""Client-specific drivers. Model turns are scripted locally for Claude Code."""

import asyncio
import json
import os
import re
import secrets
import shutil
from contextlib import asynccontextmanager
from http.server import BaseHTTPRequestHandler
from pathlib import Path

from gateway import listening, normalized

q = json.dumps


def executable(name):
    hit = shutil.which(name)
    return os.path.abspath(hit) if hit else None


codex = executable("codex")
claude = executable("claude")


def evaluate(report, case, result):
    passed = False
    if result.get("isError") is True:
        reason = "tool_error"
    elif not isinstance(result.get("content"), list):
        reason = "missing_content"
    else:
        try:
            raw = [c["text"] for c in result["content"] if c.get("type") == "text"]
            if "contains" in case and not any(case["contains"] in t for t in raw):
                raise ValueError()
            for path, expected in case.get("equals", {}).items():
                value = result.get("structuredContent")
                if value is None:
                    value = json.loads(raw[0])
                for key in path.split("."):
                    if isinstance(value, list):
                        value = len(value) if key == "length" else value[int(key)]
                    else:
                        value = value[key]
                if normalized(value) != normalized(expected):
                    raise ValueError()
            passed = True
            reason = "ok"
        except (IndexError, KeyError, TypeError, ValueError):
            reason = "assertion"
    report["checks"].append(
        {"case": len(report["checks"]) + 1, "passed": passed, "reason": reason}
    )


@asynccontextmanager
async def child(*args):
    proc = await asyncio.create_subprocess_exec(
        *args, stdin=-1, stdout=-1, stderr=-3, limit=4194304
    )
    try:
        yield proc
    finally:
        if proc.returncode is None:
            proc.stdin.close()
            try:
                await asyncio.wait_for(proc.wait(), 2)
            except TimeoutError:
                proc.kill()
                await proc.wait()


async def codex_run(url, cases, report):
    config = f"url = {q(url)}"
    Path("config.toml").write_text("[mcp_servers.lab]\n" + config + "\n")
    async with child(codex, "--disable", "plugins", "app-server") as p:
        seq = 0

        async def rpc(method, **params):
            nonlocal seq
            seq += 1
            payload = {"method": method, "params": params}
            if method != "initialized":
                payload["id"] = seq
            p.stdin.write((q(payload) + "\n").encode())
            if method == "initialized":
                return
            while line := await p.stdout.readline():
                response = json.loads(line)
                if response.get("id") == seq and "method" not in response:
                    if "error" in response:
                        raise RuntimeError(method, response["error"]["code"])
                    return response["result"]
            raise RuntimeError("Unexpected client exit")

        await rpc(
            "initialize",
            clientInfo={"name": "mcp_lab", "version": "1.0"},
            capabilities={"experimentalApi": True},
        )
        await rpc("initialized")
        thread = await rpc(
            "thread/start", ephemeral=True, approvalPolicy="never", sandbox="read-only"
        )
        tid = thread["thread"]["id"]
        status = await rpc("mcpServerStatus/list", threadId=tid, serverName="lab")
        tools = status["data"][0]["tools"]
        report["visible"] = len(tools)
        for case in cases:
            if case["tool"] not in tools:
                raise ValueError("tool missing")
            result = await rpc(
                "mcpServer/tool/call",
                threadId=tid,
                server="lab",
                tool=case["tool"],
                arguments=case["args"],
            )
            evaluate(report, case, result)


class Model(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        state = self.server.state
        if self.headers.get("x-api-key") != state["key"] or "Origin" in self.headers:
            self.send_error(403)
            return
        size = int(self.headers.get("Content-Length", "0"))
        if not 0 < size <= 8 * 1024 * 1024:
            self.send_error(413)
            return
        data = json.loads(self.rfile.read(size))
        if not self.path.startswith("/v1/messages?") and self.path != "/v1/messages":
            self.send_error(404)
            return
        ctx = self.server.state
        results = [
            block
            for m in data["messages"]
            if isinstance(m["content"], list)
            for block in m["content"]
            if block.get("type") == "tool_result"
        ]
        ctx["results"] = results
        n = len(results)
        if "tools" in data:
            ctx["visible"].update(
                t["name"]
                for t in data["tools"]
                if t.get("name", "").startswith("mcp__lab__")
            )
        plans = ctx["plans"]
        msg = {
            "id": f"msg_lab{n}",
            "model": data["model"],
            "type": "message",
            "role": "assistant",
            "content": [],
            "stop_reason": None,
            "stop_sequence": None,
            "usage": {"input_tokens": 1, "output_tokens": 1},
        }
        if n < len(plans):
            tool = "mcp__lab__" + plans[n]["tool"]
            block = {
                "type": "tool_use",
                "id": f"toolu_lab{n}",
                "name": tool,
                "input": {},
            }
            delta = {
                "type": "input_json_delta",
                "partial_json": json.dumps(plans[n]["args"]),
            }
            reason = "tool_use"
        else:
            block = {"type": "text", "text": ""}
            delta = {"type": "text_delta", "text": "Done"}
            reason = "end_turn"
        events = [
            {"type": "message_start", "message": msg},
            {"type": "content_block_start", "index": 0, "content_block": block},
            {"type": "content_block_delta", "index": 0, "delta": delta},
            {"type": "content_block_stop", "index": 0},
            {
                "type": "message_delta",
                "delta": {"stop_reason": reason, "stop_sequence": None},
                "usage": msg["usage"],
            },
            {"type": "message_stop"},
        ]
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        for event in events:
            self.wfile.write(
                f"event: {event['type']}\ndata: {json.dumps(event)}\n\n".encode()
            )


async def claude_run(url, cases, report):
    ctx = {
        "key": secrets.token_hex(32),
        "visible": set(),
        "results": None,
        "plans": cases,
    }
    with listening(Model, ctx) as api:
        os.environ.update(
            ANTHROPIC_API_KEY=ctx["key"],
            ANTHROPIC_BASE_URL=api,
            CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC="1",
        )
        config = {"mcpServers": {"lab": {"type": "http", "url": url}}}
        allowed = ["mcp__lab__" + case["tool"] for case in cases]
        async with child(
            claude,
            "--bare",
            "--strict-mcp-config",
            "--mcp-config",
            q(config),
            "--tools",
            "",
            "--permission-mode",
            "dontAsk",
            "--max-turns",
            str(len(cases) + 1),
            *(["--allowedTools", *allowed] if allowed else []),
            "-p",
            "Run the scripted checks.",
        ) as proc:
            proc.stdin.close()
            await proc.communicate()
            if proc.returncode != 0 or ctx["results"] is None:
                raise RuntimeError()
        report["visible"] = len(ctx["visible"])
        for index, (case, reply) in enumerate(zip(cases, ctx["results"], strict=True)):
            if reply.get("tool_use_id") != f"toolu_lab{index}":
                raise RuntimeError("Unexpected scripted tool use ID")
            blocks = reply.get("content", [])
            if isinstance(blocks, str):
                blocks = [{"type": "text", "text": blocks}]
            evaluate(
                report,
                case,
                {"content": blocks, "isError": reply.get("is_error", False)},
            )


async def sdk_run(url, cases, report):
    from mcp import ClientSession
    from mcp.client.streamable_http import streamable_http_client

    async with (
        streamable_http_client(url) as streams,
        ClientSession(*streams[:2]) as session,
    ):
        await session.initialize()
        names = set()
        cursor = None
        for _ in range(50):
            page = await session.list_tools(cursor=cursor)
            names.update(t.name for t in page.tools)
            cursor = page.nextCursor
            if not cursor:
                break
        if cursor:
            raise RuntimeError("page limit")
        report["visible"] = len(names)
        for case in cases:
            if case["tool"] not in names:
                raise ValueError("tool missing")
            result = await session.call_tool(case["tool"], case["args"])
            evaluate(report, case, result.model_dump(by_alias=True))


async def version(key):
    if key == "sdk":
        from importlib.metadata import version as installed

        return installed("mcp")
    argv = [codex] if key == "codex" else [claude, "--bare"]
    async with child(*argv, "--version") as proc:
        proc.stdin.close()
        out, _ = await asyncio.wait_for(proc.communicate(), 15)
        return re.search(r"[0-9]+\.[0-9]+\.[0-9]+[a-zA-Z0-9.-]*", out.decode())[0]
