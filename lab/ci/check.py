"""Run a single pinned client in an isolated process and save JSONL only."""

import argparse
import base64
import hashlib
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path
from urllib.request import urlopen

here = Path(__file__).resolve().parent


def install(client, dest):
    os_name = {"Darwin": "darwin", "Linux": "linux", "Windows": "win32"}[
        platform.system()
    ]
    arch = {"amd64": "x64", "x86_64": "x64", "arm64": "arm64"}[
        platform.machine().lower()
    ]
    entry = json.loads((here / "binaries.json").read_text())[
        f"{client}-{os_name}-{arch}"
    ]
    program = client + (".exe" if os.name == "nt" else "")
    with tempfile.TemporaryFile() as buf:
        with urlopen(entry["tarball"], timeout=90) as archive:
            shutil.copyfileobj(archive, buf)
        buf.seek(0)
        checksum = base64.b64encode(
            hashlib.file_digest(buf, "sha512").digest()
        ).decode()
        if entry["integrity"] != "sha512-" + checksum:
            raise ValueError("client checksum mismatch")
        buf.seek(0)
        with tarfile.open(fileobj=buf, mode="r|gz") as package:
            for member in package:
                if member.isfile() and member.name.split("/")[-1] == program:
                    exe = dest / program
                    with exe.open("xb") as out:
                        shutil.copyfileobj(package.extractfile(member), out)
                    exe.chmod(0o755)
                    return
    raise ValueError("native program missing")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("client", choices=["codex", "claude", "sdk"])
    client = parser.parse_args().client
    folder = Path("evidence")
    folder.mkdir(exist_ok=True)
    file = folder / f"{client}.jsonl"
    file.unlink(missing_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        if client != "sdk":
            install(client, Path(tmp))
        env = {
            k: os.environ[k]
            for k in ("SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT")
            if k in os.environ
        }
        env.update(
            PATH=tmp + os.pathsep + os.environ["PATH"],
            HOME=tmp,
            USERPROFILE=tmp,
            PYTHONUTF8="1",
        )
        proc = subprocess.run(
            [sys.executable, str(here.parent / "run.py"), client],
            check=False,
            cwd=tmp,
            env=env,
            capture_output=True,
            text=True,
            timeout=240,
        )
        rows = [json.loads(line) for line in proc.stdout.splitlines()]
        if rows:
            file.write_text(
                "".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8"
            )
        if proc.returncode or [row["transport"] for row in rows] != ["stdio", "http"]:
            frames = [
                s.strip().split(" in ")[-1]
                for s in proc.stderr.splitlines()
                if 'run.py"' in s and " in " in s
            ]
            print(f"{client}: {len(rows)}/2 transports completed", flush=True)
            print("Failure in", ", ".join(f for f in frames if f.isidentifier()))
            for line in proc.stderr.splitlines():
                if re.fullmatch(r"mock requests=\d+ found=[01] results=\d+", line):
                    print(line)
                error = re.match(r"^([A-Za-z]+Error)(?:: \[((?:WinError|Errno) \d+)\])?", line)
                if error:
                    print(error[1], error[2] or "")
            sys.exit(1)
        for row in rows:
            print(
                row["client"],
                row["os"],
                row["arch"],
                row["transport"],
                row["result"],
                row["string_input_result"],
            )


if __name__ == "__main__":
    main()
