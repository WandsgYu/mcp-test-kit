"""Run the public synthetic MCP suite without importing personal credentials."""
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from check import install

root = Path(__file__).resolve().parents[2]
client = sys.argv[1]
if client not in {"sdk","claude","codex"}:
    raise SystemExit(2)
with tempfile.TemporaryDirectory() as tmp:
    if client != "sdk":
        install(client, Path(tmp))
    env = {k:os.environ[k] for k in ("SYSTEMROOT","WINDIR","COMSPEC","PATHEXT") if k in os.environ}
    env.update(PATH=tmp+os.pathsep+os.environ["PATH"],HOME=tmp,USERPROFILE=tmp,PYTHONUTF8="1")
    command = [sys.executable,str(root/"service/check.py"),"https://mcpservertest.com/mcp",
               "--clients",client,"--out",str(root/"result"),"--suite",str(root/"service/copper.json"),
               "--authorize-read-only"]
    proc = subprocess.run(command, cwd=tmp, env=env, timeout=240)
    raise SystemExit(proc.returncode)
