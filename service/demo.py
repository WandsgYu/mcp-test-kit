"""Run against the local synthetic copper service."""

import os
import shutil
import subprocess
import sys
from pathlib import Path

os.environ.pop("MCP_TOKEN", None)
root = Path(__file__).resolve().parent.parent
proc = subprocess.Popen(
    [shutil.which("node"), str(root / "acceptance/server.mjs"), "--port", "0"],
    stdout=subprocess.PIPE,
    text=True,
    env={},
)
try:
    url = proc.stdout.readline().strip()
    if not url.startswith("http://127.0.0.1:"):
        raise RuntimeError("Failed to start demo")
    sys.exit(
        subprocess.call(
            [sys.executable, str(root / "service/check.py"), url, *sys.argv[1:]]
        )
    )
finally:
    proc.terminate()
    proc.wait()
