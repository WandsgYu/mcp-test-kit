"""Hosted CI only. One call to an ephemeral synthetic endpoint."""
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
    if (os.environ.pop("PULSE_CI", "") != "synthetic-only"
            or not re.fullmatch(r"https://mcpservertest\.com/pulse/[a-f0-9]{48}/mcp", url)):
        raise ValueError()
    path = str(Path.cwd())
    os.environ.update(CODEX_HOME=path, CLAUDE_CONFIG_DIR=path, XDG_CONFIG_HOME=path,
                      DISABLE_AUTOUPDATER="1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC="1",
                      NO_PROXY="localhost,127.0.0.1", no_proxy="localhost,127.0.0.1")
    run = {"codex": clients.codex_run, "claude": clients.claude_run, "sdk": clients.sdk_run}[name]
    version = await clients.version(name)
    matched = []

    def emit(report, case, reply):
        if reply.get("isError"):
            raise ValueError()
        texts = [x["text"] for x in reply["content"] if x.get("type") == "text"]
        expected = {"code": payload["code"]}
        if len(texts) != 1 or json.loads(texts[0]) != expected:
            raise ValueError()
        if name != "claude" and reply.get("structuredContent") != expected:
            raise ValueError()
        matched.append(True)

    clients.evaluate = emit
    report = {}
    await asyncio.wait_for(run(url, [{"tool": "read_probe_code", "args": {}}], report), 90)
    print(json.dumps({"version": version, "visible": report["visible"], "matched": matched == [True]}))


if __name__ == "__main__":
    asyncio.run(main())
