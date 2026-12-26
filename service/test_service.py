import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from http.server import BaseHTTPRequestHandler
from pathlib import Path

from check import validate
from clients import evaluate
from gateway import State, endpoint, listening, packet

HERE = Path(__file__).resolve().parent
SUITE = json.loads((HERE / "build.json").read_text(encoding="utf8"))
TOKEN = "TEST_TOKEN_NEVER_INCLUDE_IN_REPORT"
SECRET = "CONFIDENTIAL_FIXTURE"


class LocalMCP(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        if self.headers.get("Authorization") != "Bearer " + TOKEN:
            self.send_error(401)
            return
        msg = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        method = msg["method"]
        self.server.state.append(method)
        if method == "notifications/initialized":
            self.send_response(202)
            self.end_headers()
            return
        if method == "initialize":
            response = {
                "protocolVersion": "2025-11-25",
                "capabilities": {"tools": {}},
                "serverInfo": {"name": SECRET, "version": "1.0.0"},
            }
        elif method == "tools/list":
            response = {
                "tools": [
                    {
                        "name": "get_duration",
                        "description": SECRET,
                        "inputSchema": {"type": "object"},
                        "annotations": {"readOnlyHint": True},
                    }
                ]
            }
        else:
            response = {"content": [{"type": "text", "text": SECRET}]}
        body = json.dumps(
            {"jsonrpc": "2.0", "id": msg["id"], "result": response}
        ).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


class Service(unittest.TestCase):
    def test_endpoint(self):
        for url in [
            "http://example.com",
            "https://user:a@example.com",
            "https://example.com/?token=1",
            "https://example.com/#secret",
            "file:///tmp",
        ]:
            with self.assertRaises(ValueError):
                endpoint(url)

    def test_scope(self):
        state = State("http://127.0.0.1/mcp", None, SUITE)
        call = {
            "method": "tools/call",
            "params": {"name": "get_duration", "arguments": {}},
        }
        for hints in [
            {},
            {"readOnlyHint": False},
            {"readOnlyHint": True, "destructiveHint": True},
        ]:
            state.tools.clear()
            state.observe(
                "tools/list",
                {"result": {"tools": [{"name": "get_duration", "annotations": hints}]}},
            )
            with self.assertRaises(PermissionError):
                state.authorize(call)
        state.tools["get_duration"] = True
        with self.assertRaises(PermissionError):
            state.authorize(
                {
                    "method": "tools/call",
                    "params": {"name": "get_duration", "arguments": {"extra": True}},
                }
            )
        state.authorize(call)
        with self.assertRaises(PermissionError):
            state.authorize(call)

    def test_sse(self):
        response = io.BytesIO(b': comment\n\ndata: {"id":1,"result":{"tools":[]}}\n\n')
        response.getheader = lambda *args: "text/event-stream"
        self.assertEqual(packet(response, 1)[1]["result"], {"tools": []})

    def test_assertions(self):
        report = {"checks": []}
        evaluate(
            report,
            SUITE[0],
            {"content": [], "structuredContent": {"value": "72150", "unit": "毫秒"}},
        )
        self.assertFalse(report["checks"][0]["passed"])
        with self.assertRaises(ValueError):
            validate([{"tool": "get_duration", "args": {}}])

    def test_token_and_privacy(self):
        events = []
        with tempfile.TemporaryDirectory() as tmp, listening(LocalMCP, events) as url:
            out = Path(tmp) / "out"
            command = [
                sys.executable,
                str(HERE / "check.py"),
                url + "/" + SECRET,
                "--clients",
                "sdk",
                "--out",
                str(out),
            ]
            env = {**os.environ, "MCP_TOKEN": TOKEN}
            blocked = subprocess.run(
                command + ["--suite", str(HERE / "build.json")],
                env=env,
                capture_output=True,
            )
            self.assertEqual(blocked.returncode, 2)
            self.assertEqual(events, [])
            run = subprocess.run(command, capture_output=True, env=env, timeout=30)
            self.assertEqual(run.returncode, 0)
            self.assertNotIn("tools/call", events)
            self.assertIn("tools/list", events)
            public = (
                run.stdout
                + run.stderr
                + b"".join(f.read_bytes() for f in out.iterdir())
            )
            self.assertNotIn(TOKEN.encode(), public)
            self.assertNotIn(SECRET.encode(), public)


if __name__ == "__main__":
    unittest.main()
