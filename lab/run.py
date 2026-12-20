"""Run clients against a private loopback fixture without a model turn."""

import argparse
import asyncio
import json
import os
import platform
import shutil
import sys
import tempfile
import time
from contextlib import asynccontextmanager, chdir
from importlib.metadata import version
from pathlib import Path

fixture = str(Path(__file__).with_name("fixture.mjs").resolve())


def executable(name):
    # Windows can resolve a PATH hit to .\name.exe before we enter the test HOME.
    path = shutil.which(name)
    return os.path.abspath(path) if path else None


node = executable("node")
claude = executable("claude")
codex = executable("codex")
q = json.dumps


@asynccontextmanager
async def child(*args):
    proc = await asyncio.create_subprocess_exec(*args, stdin=-1, stdout=-1, stderr=-3)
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


async def codex_run(url, args):
    config = f"url = {q(url)}" if url else f"command = {q(node)}\nargs = {q(args)}"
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
        assert "sum" in tools, list(tools)
        elapsed = time.monotonic()
        results = []
        for a in [19, "19"]:
            results.append(
                await rpc(
                    "mcpServer/tool/call",
                    threadId=tid,
                    server="lab",
                    tool="sum",
                    arguments={"a": a, "b": 23},
                )
            )
        return elapsed, results


async def sdk_run(url, args):
    from mcp import ClientSession, StdioServerParameters
    from mcp.client.stdio import stdio_client
    from mcp.client.streamable_http import streamable_http_client

    ctx = (
        streamable_http_client(url)
        if url
        else stdio_client(StdioServerParameters(command=node, args=args))
    )
    async with ctx as streams, ClientSession(*streams[:2]) as session:
        await session.initialize()
        assert "sum" in [t.name for t in (await session.list_tools()).tools]
        elapsed = time.monotonic()
        results = []
        for a in [19, "19"]:
            result = await session.call_tool("sum", {"a": a, "b": 23})
            results.append(result.model_dump())
        return elapsed, results


async def claude_run(url, args):
    from claude_mock import scripted_model

    config = {"type": "http", "url": url} if url else {"command": node, "args": args}
    with scripted_model() as server:
        os.environ.update(
            ANTHROPIC_API_KEY="local-only",
            ANTHROPIC_BASE_URL="http://127.0.0.1:" + str(server.server_port),
            CLAUDE_CONFIG_DIR=os.getcwd(),
            CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC="1",
        )
        async with child(
            claude,
            "--bare",
            "--strict-mcp-config",
            "--mcp-config",
            q({"mcpServers": {"lab": config}}),
            "--allowedTools",
            "mcp__lab__sum",
            "--permission-mode",
            "dontAsk",
            "--max-turns",
            "3",
            "-p",
            "Test sum.",
        ) as p:
            try:
                p.stdin.close()
                await p.communicate()
            finally:
                print(f"mock requests={server.requests} found={int(server.found)} results={len(server.results)}", file=sys.stderr)
            assert p.returncode == 0 and server.found
            return None, [
                {"content": r["content"], "isError": r.get("is_error", False)}
                for r in server.results
            ]


async def run(client, mode):
    trace = Path.cwd() / "trace"
    args = [fixture, mode, str(trace)]

    async def check(url=None):
        start = time.monotonic()
        discovered, results = await client(url, args)
        good, bad = results
        assert good["content"][0]["text"] == "42" and not good.get("isError")
        second = bad["content"][0]["text"]
        events = [json.loads(line) for line in trace.read_text().splitlines()]
        types = [e["aType"] for e in events if e["method"] == "tools/call"]
        expected = "number" if client == claude_run else "string"
        assert types == ["number", expected], types
        if expected == "string":
            assert bad.get("isError") and second == "Expected two small integers"
        else:
            assert not bad.get("isError") and second == "42"
        return {
            "transport": mode,
            "discovery_ms": round((discovered - start) * 1000) if discovered else None,
            "result": good["content"][0]["text"],
            "string_input_result": second,
            "string_input_isError": bool(bad.get("isError")),
            "events": events,
        }

    if mode == "stdio":
        return await check()
    async with child(node, *args) as p:
        url = (await p.stdout.readline()).decode().strip()
        assert url.startswith("http://127.0.0.1:")
        return await check(url)


async def client_version(*args):
    async with child(*args, "--version") as proc:
        proc.stdin.close()
        out, _ = await asyncio.wait_for(proc.communicate(), 30)
        assert proc.returncode == 0
        return out.decode().strip()


async def main():
    if not __debug__:
        raise RuntimeError("Run with Python assertions enabled")
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "clients", nargs="*", help="codex sdk claude (default all installed)"
    )
    available = {"codex": codex_run, "sdk": sdk_run, "claude": claude_run}
    selected = parser.parse_args().clients or (["codex"] if codex else []) + ["sdk"] + (
        ["claude"] if claude else []
    )
    if (
        not node
        or ("claude" in selected and not claude)
        or ("codex" in selected and not codex)
    ):
        parser.error("node and selected CLIs must be on PATH")
    if not set(selected).issubset(available):
        parser.error("choose codex, sdk or claude")
    temp_root = tempfile.gettempdir()
    system = {
        key: os.environ[key]
        for key in ("SYSTEMROOT", "WINDIR", "COMSPEC")
        if key in os.environ
    }
    if os.name == "nt":
        system["PATHEXT"] = ".EXE;.CMD;.BAT;.COM"
        bash = Path(r"C:\Program Files\Git\bin\bash.exe")
        if bash.is_file():
            system["CLAUDE_CODE_GIT_BASH_PATH"] = str(bash)
    os.environ.clear()
    os.environ.update(system)
    os.environ.update(
        PATH=os.path.dirname(node) + os.pathsep + os.defpath, LANG="en_US.UTF-8"
    )
    if os.name == "nt":
        os.environ["PATH"] += os.pathsep + str(Path(system["SYSTEMROOT"]) / "System32")
    for key in selected:
        client = available[key]
        for mode in ["stdio", "http"]:
            with tempfile.TemporaryDirectory(dir=temp_root) as d, chdir(d):
                os.environ.update(
                    HOME=d,
                    CODEX_HOME=d,
                    TMPDIR=d,
                    TMP=d,
                    TEMP=d,
                    USERPROFILE=d,
                    CLAUDE_CONFIG_DIR=d,
                )
                if os.name == "nt":
                    os.environ.update(APPDATA=d, LOCALAPPDATA=d)
                if client == codex_run:
                    name = await client_version(codex)
                elif client == sdk_run:
                    name = "Python mcp " + version("mcp")
                else:
                    name = await client_version(claude, "--bare")
                result = await asyncio.wait_for(run(client, mode), 75)
                print(
                    q(
                        dict(
                            client=name,
                            os=platform.system(),
                            arch=platform.machine(),
                            **result,
                        )
                    ),
                    flush=True,
                )


if __name__ == "__main__":
    asyncio.run(main())
