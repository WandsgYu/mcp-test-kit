"""Run a single installed driver against one ephemeral loopback relay."""
import asyncio
import json
import os
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "service"))
import clients


async def main():
    data = json.load(sys.stdin)
    name = data["client"]
    url = data["url"]
    if not re.fullmatch(r"http://127\.0\.0\.1:\d+/[0-9a-f-]{36}/mcp", url):
        raise ValueError()
    home = str(Path.cwd().resolve())
    temp = Path(home) / "tmp"
    temp.mkdir(exist_ok=True)
    os.environ.clear()
    os.environ.update(
        HOME=home, USERPROFILE=home, TMPDIR=str(temp), CLAUDE_CODE_TMPDIR=str(temp), XDG_CONFIG_HOME=home,
        CODEX_HOME=home, CLAUDE_CONFIG_DIR=home, PATH=os.defpath,
        DISABLE_AUTOUPDATER="1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC="1",
        LANG="en_US.UTF-8",
        NO_PROXY="localhost,127.0.0.1,::1", no_proxy="localhost,127.0.0.1,::1",
    )
    exe = {"codex": clients.codex, "claude": clients.claude, "sdk": None}[name]
    if name != "sdk":
        if not exe:
            raise FileNotFoundError()
        exe = str(Path(exe).resolve())
        original = clients.child

        def jailed(cmd, *args):
            if str(Path(cmd).resolve()) != exe:
                raise ValueError()
            policy = data["policy"].replace('"@NATIVE@"', json.dumps(exe))
            api = os.environ.get("ANTHROPIC_BASE_URL")
            if api:
                address = urlsplit(api)
                if address.hostname != "127.0.0.1" or not address.port:
                    raise ValueError()
                policy += f'\n(allow network-outbound (remote ip "localhost:{address.port}"))'
            return original("/usr/bin/sandbox-exec", "-p", policy, exe, *args)

        clients.child = jailed

    version = await clients.version(name)
    if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+[a-zA-Z0-9.-]{0,32}", version):
        raise ValueError()
    print(json.dumps({"version": version}), flush=True)
    if not data["cases"]:
        return

    def emit(report, case, result):
        body = {k: result[k] for k in ("content", "structuredContent", "isError") if k in result}
        print(json.dumps({"index": case["index"], "reply": body}, allow_nan=False), flush=True)

    clients.evaluate = emit
    report = {}
    driver = {"sdk": clients.sdk_run, "claude": clients.claude_run, "codex": clients.codex_run}[name]
    await asyncio.wait_for(driver(url, data["cases"], report), data["timeout"] / 1000)
    print(json.dumps({"visible": report["visible"]}), flush=True)


def classify(exc):
    if isinstance(exc, BaseExceptionGroup):
        for nested in exc.exceptions:
            if classify(nested) == "OutputSchema":
                return "OutputSchema"
    if isinstance(exc, RuntimeError) and str(exc).startswith("Invalid structured content returned by tool "):
        return "OutputSchema"
    return type(exc).__name__


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except (Exception, KeyboardInterrupt) as exc:
        print(json.dumps({"error": classify(exc)}), flush=True)
        sys.exit(1)
