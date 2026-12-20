"""Run clients against a private loopback fixture using scripted calls."""

import asyncio
import json
import os
import platform
import shutil
import sys
import tempfile
from contextlib import asynccontextmanager, chdir
from datetime import UTC, datetime
from pathlib import Path

from catalog import CASES, REGIONS, TOOLS
from scripted import scripted_model

fixture = str(Path(__file__).with_name("catalog.py").resolve())


def executable(name):
    # Windows can resolve a PATH hit to .\name.exe before we enter the test HOME.
    path = shutil.which(name)
    return os.path.abspath(path) if path else None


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


async def codex_run(args):
    config = f"command = {q(sys.executable)}\nargs = {q(args)}"
    Path("config.toml").write_text("[mcp_servers.lab]\n" + config + "\n")
    async with child(codex, "app-server") as p:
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
        results = []
        for name, arguments in CASES:
            results.append(
                await rpc(
                    "mcpServer/tool/call",
                    threadId=tid,
                    server="lab",
                    tool=name,
                    arguments=arguments,
                )
            )
        return tools, results


async def claude_run(args):
    config = {"command": sys.executable, "args": args}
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
            "mcp__lab__inventory",
            "mcp__lab__returns",
            "--permission-mode",
            "dontAsk",
            "--max-turns",
            "6",
            "-p",
            "Read inventory and returns.",
        ) as proc:
            proc.stdin.close()
            await proc.communicate()
            assert proc.returncode == 0
        return server.catalog, server.results


def verify(client, variant, tools, results, events):
    assert set(tools) == {"inventory", "returns"}
    schema = tools["inventory"].get("inputSchema") or tools["inventory"]["input_schema"]
    enum = schema["properties"]["region"]["enum"]
    assert enum == REGIONS
    description = tools["inventory"]["description"]
    assert description.replace(",", "，") == TOOLS[0]["description"]
    assert [e.get("cursor") for e in events if e["method"] == "tools/list"] == [
        None,
        "page2",
    ]
    calls = [e for e in events if e["method"] == "tools/call"]
    assert [(e["name"], e["arguments"]) for e in calls] == CASES
    rows = []
    for event, result in zip(calls, results, strict=True):
        sent = event.pop("result")
        if variant == "aligned":
            assert json.loads(sent["content"][0]["text"]) == sent["structuredContent"]
        if client == "codex":
            assert result == sent
            seen = result
        else:
            assert result.get("is_error", False) == sent["isError"]
            if sent["isError"]:
                assert result["content"] == sent["content"][0]["text"]
            else:
                assert json.loads(result["content"]) == sent["structuredContent"]
            seen = {"content": result["content"], "is_error": sent["isError"]}
        rows.append({"sent": sent, "seen": seen})
    assert [r["sent"]["isError"] for r in rows] == [False, False, True, True]
    assert [r["sent"]["structuredContent"]["code"] for r in rows] == [
        "INVENTORY",
        "RETURNS",
        "LIMIT_TOO_LOW",
        "UNKNOWN_REGION",
    ]
    if variant == "aligned":
        assert [r["sent"]["structuredContent"]["count"] for r in rows[:2]] == [42, 2]
    return {
        "description": description,
        "enum_size": len(enum),
        "events": events,
        "cases": rows,
    }


async def main():
    if not __debug__ or not codex or not claude:
        sys.exit("Supply codex and claude on PATH, and enable Python assertions.")
    base = tempfile.gettempdir()
    for variant in ["split", "aligned"]:
        for name, binary, execute in [
            ("codex", codex, codex_run),
            ("claude", claude, claude_run),
        ]:
            with tempfile.TemporaryDirectory(dir=base) as d, chdir(d):
                os.environ.clear()
                os.environ.update(
                    HOME=d,
                    USERPROFILE=d,
                    CODEX_HOME=d,
                    CLAUDE_CONFIG_DIR=d,
                    TMPDIR=d,
                    PATH="/usr/bin:/bin",
                    LANG="en_US.UTF-8",
                )
                async with child(binary, "--version") as p:
                    version = (await p.stdout.readline()).decode().strip()
                trace = Path(d) / "events"
                tools, results = await asyncio.wait_for(
                    execute([fixture, str(trace), variant]), 60
                )
                events = [json.loads(l) for l in trace.read_text().splitlines()]
                report = verify(name, variant, tools, results, events)
                print(
                    q(
                        dict(
                            timestamp=datetime.now(UTC).isoformat(),
                            client=version,
                            variant=variant,
                            os=platform.platform(),
                            arch=platform.machine(),
                            **report,
                        ),
                        ensure_ascii=False,
                    ),
                    flush=True,
                )


if __name__ == "__main__":
    asyncio.run(main())
