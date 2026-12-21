"""One fixed read, with a clean environment, on the public CI runner only."""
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
    if (os.environ.pop("INVENTORY_CI", "") != "synthetic-only"
            or not re.fullmatch(r"http://127\.0\.0\.1:\d+/[0-9a-f-]{36}/mcp", url)):
        raise ValueError()
    path = str(Path.cwd())
    os.environ.update(CODEX_HOME=path, CLAUDE_CONFIG_DIR=path, XDG_CONFIG_HOME=path,
                      DISABLE_AUTOUPDATER="1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC="1",
                      NO_PROXY="localhost,127.0.0.1", no_proxy="localhost,127.0.0.1")
    run = {"codex": clients.codex_run, "claude": clients.claude_run, "sdk": clients.sdk_run}[name]
    version = await clients.version(name)
    print(json.dumps({"version": version}), flush=True)

    def emit(report, case, reply):
        print(json.dumps({"reply": {k: reply.get(k) for k in ("content", "structuredContent", "isError")}}))

    clients.evaluate = emit
    report = {}
    await asyncio.wait_for(run(url, [{"tool":"get_inventory", "args":{}}], report), 45)
    print(json.dumps({"visible": report["visible"]}))


if __name__ == "__main__":
    asyncio.run(main())
