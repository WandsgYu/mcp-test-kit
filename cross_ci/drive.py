"""Run one hosted client in a fresh home against a loopback relay."""
import asyncio
import json
import os
from pathlib import Path
import re
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "service"))
import clients


async def main():
    payload = json.load(sys.stdin)
    name, url = payload["client"], payload["url"]
    if (os.environ.pop("CROSS_CI", "") != "synthetic-only"
            or not re.fullmatch(r"http://127\.0\.0\.1:\d+/[0-9a-f-]{36}/mcp", url)):
        raise ValueError()
    path = str(Path.cwd())
    os.environ.update(CODEX_HOME=path, CLAUDE_CONFIG_DIR=path, XDG_CONFIG_HOME=path,
                      DISABLE_AUTOUPDATER="1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC="1",
                      NO_PROXY="localhost,127.0.0.1", no_proxy="localhost,127.0.0.1")
    run = {"codex": clients.codex_run, "claude": clients.claude_run, "sdk": clients.sdk_run}[name]
    version = await clients.version(name)
    print(json.dumps({"version": version}), flush=True)

    if not payload["cases"]:
        return

    def emit(report, case, reply):
        print(json.dumps({"index": case["index"], "reply": {k: reply[k] for k in ("content", "structuredContent", "isError") if k in reply}}, allow_nan=False))

    clients.evaluate = emit
    report = {}
    await asyncio.wait_for(run(url, payload["cases"], report), payload["timeout"] / 1000)
    print(json.dumps({"visible": report["visible"]}))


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
