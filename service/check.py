"""Authorized local MCP compatibility checks."""

import argparse
import asyncio
import json
import os
import platform
import re
import sys
import tempfile
import time
from contextlib import chdir, redirect_stderr, contextmanager
from datetime import datetime, timezone
from pathlib import Path

from clients import claude, claude_run, codex, codex_run, sdk_run, version
from gateway import Handler, State, endpoint, listening, normalized

drivers = {"codex": codex_run, "sdk": sdk_run, "claude": claude_run}


@contextmanager
def isolated_home(base):
    # Windows may retain file handles briefly after a client exits.
    home = tempfile.TemporaryDirectory(dir=base)
    try:
        with chdir(home.name):
            yield home.name
    finally:
        for delay in (0, .1, .3, 1, 2, 4):
            if delay:
                time.sleep(delay)
            try:
                home.cleanup()
                break
            except PermissionError:
                if os.name != "nt" or delay == 4:
                    raise


def validate(cases):
    if not isinstance(cases, list) or not 1 <= len(cases) <= 20:
        raise ValueError()
    for test in cases:
        if not isinstance(test, dict) or set(test) - {
            "tool",
            "args",
            "equals",
            "contains",
        }:
            raise ValueError()
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,100}", test["tool"]) or not isinstance(
            test["args"], dict
        ):
            raise ValueError()
        if "contains" in test and (
            not isinstance(test["contains"], str) or not test["contains"]
        ):
            raise ValueError()
        if "equals" in test and (
            not isinstance(test["equals"], dict)
            or not test["equals"]
            or any(not k for k in test["equals"])
        ):
            raise ValueError()
        if "contains" not in test and "equals" not in test:
            raise ValueError()
    normalized(cases)
    return cases


async def test_one(key, url, token, cases):
    report = {
        "client": key,
        "version": None,
        "visible": None,
        "checks": [],
        "error": None,
    }
    start = time.monotonic()
    state = State(url, token, cases)
    try:
        if (key == "claude" and not claude) or (key == "codex" and not codex):
            raise ImportError()
        report["version"] = await version(key)
        with listening(Handler, state) as local:
            await asyncio.wait_for(
                drivers[key](local + state.route, cases, report), 120
            )
        if (
            not state.initialized
            or not state.pages
            or state.more
            or report["visible"] != len(state.tools)
        ):
            report["error"] = "incomplete_discovery"
        elif state.calls != len(cases) or len(report["checks"]) != len(cases):
            report["error"] = "incomplete_execution"
        elif not all(check["passed"] for check in report["checks"]):
            report["error"] = "case_failed"
    except ImportError:
        report["error"] = "missing_client"
    except TimeoutError:
        report["error"] = "timeout"
    except Exception:
        report["error"] = "client_failed"
    report.update(
        pages=state.pages,
        tools=len(state.tools),
        protocol=state.protocol,
        calls=state.calls,
        events=state.events,
        elapsed_ms=round(1000 * (time.monotonic() - start)),
    )
    report["error"] = state.problem or report["error"]
    return report


def markdown(data):
    lines = [
        "# MCP 客户端兼容性报告",
        "",
        data["utc"] + " · " + data["os"] + " · " + data["arch"],
        "",
        "测试模式为"
        + ("授权只读调用" if data["planned"] else "工具发现")
        + "。每个客户端计划调用 "
        + str(data["planned"])
        + " 次。",
        "",
        "| 客户端 | 版本 | 协议 | 工具列表响应次数 | 可见工具 | 调用 | 断言通过用例 | 结果 |",
        "| --- | --- | --- | ---: | ---: | ---: | ---: | --- |",
    ]
    for r in data["runs"]:
        count = sum(c["passed"] for c in r["checks"])
        lines.append(
            f"| {r['client']} | {r['version'] or '—'} | {r['protocol'] or '—'} | {r['pages']} | {r['visible'] if r['visible'] is not None else '—'} | {r['calls']} | {count} | {r['error'] or '通过'} |"
        )
    lines.extend(
        [
            "",
            "Codex 使用 app-server 直调，Claude Code 使用本地脚本驱动工具选择，SDK 使用 Python ClientSession。",
            "",
        ]
    )
    for r in data["runs"]:
        for test in r["checks"]:
            if not test["passed"]:
                lines.append(f"- {r['client']} 用例 {test['case']} · {test['reason']}")
    return "\n".join(lines) + "\n"


async def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument(
        "--clients", choices=drivers, nargs="+", default=["codex", "sdk"]
    )
    parser.add_argument("--suite", type=Path)
    parser.add_argument("--authorize-read-only", action="store_true")
    args = parser.parse_args()
    token = os.environ.pop("MCP_TOKEN", None)
    if token is not None and not re.fullmatch(r"[!-~]{1,4096}", token):
        parser.error("Invalid MCP_TOKEN")
    if bool(args.suite) != args.authorize_read_only:
        parser.error("Provide --suite and --authorize-read-only together")
    if len(args.clients) != len(set(args.clients)):
        parser.error("Choose each client once")
    try:
        endpoint(args.url)
        cases = []
        if args.suite:
            if args.suite.stat().st_size > 262144:
                raise ValueError()
            cases = validate(json.loads(args.suite.read_text(encoding="utf8")))
    except Exception:
        parser.error("Invalid endpoint or suite")
    try:
        args.out.mkdir(mode=0o700)
    except OSError:
        parser.error("Choose a new report directory")
    data = {
        "utc": datetime.now(timezone.utc).isoformat(),
        "os": platform.system(),
        "arch": platform.machine(),
        "planned": len(cases),
        "runs": [],
    }
    tmp = tempfile.gettempdir()
    system = {
        k: os.environ[k]
        for k in ["SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT"]
        if k in os.environ
    }
    if os.name == "nt":
        bash = Path(r"C:\Program Files\Git\bin\bash.exe")
        if bash.is_file():
            system["CLAUDE_CODE_GIT_BASH_PATH"] = str(bash)
    for key in args.clients:
        with isolated_home(tmp) as d:
            os.environ.clear()
            os.environ.update(system)
            os.environ.update(
                HOME=d,
                TEMP=d,
                TMP=d,
                TMPDIR=d,
                USERPROFILE=d,
                CODEX_HOME=d,
                CLAUDE_CONFIG_DIR=d,
                PATH=os.defpath,
                LANG="en_US.UTF-8",
            )
            if os.name == "nt":
                os.environ.update(APPDATA=d, LOCALAPPDATA=d)
            # SDKs can log response bodies and full URLs on malformed input.
            with open(os.devnull, "w") as sink, redirect_stderr(sink):
                row = await test_one(key, args.url, token, cases)
            data["runs"].append(row)
        print(
            key,
            row["error"] or "ok",
            row["tools"],
            "tools",
            row["calls"],
            "calls",
            flush=True,
        )
    (args.out / "report.json").write_text(
        json.dumps(data, indent=2) + "\n", encoding="utf8"
    )
    (args.out / "report.md").write_text(markdown(data), encoding="utf8")
    return int(any(r["error"] for r in data["runs"]))


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
