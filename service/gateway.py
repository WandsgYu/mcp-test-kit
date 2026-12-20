"""An ephemeral loopback relay. Clients never receive the upstream credential."""

import http.client
import json
import secrets
import ssl
import time
import threading
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

LIMIT = 4 * 1024 * 1024
DISCOVERY = {
    "initialize",
    "notifications/initialized",
    "ping",
    "tools/list",
    "resources/list",
    "resources/templates/list",
    "prompts/list",
    "server/discover",
}


def endpoint(url):
    u = urlsplit(url)
    if (
        u.scheme not in {"http", "https"}
        or not u.hostname
        or u.username is not None
        or u.query
        or u.fragment
        or "\\" in url
        or any(c.isspace() for c in url)
    ):
        raise ValueError("Use a plain endpoint without credentials, query or fragment")
    if u.scheme == "http" and u.hostname not in {"127.0.0.1", "::1"}:
        raise ValueError("Use TLS except for a loopback literal")
    if u.port == 0:
        raise ValueError("Invalid port")
    return u


def packet(response, request_id):
    kind = response.getheader("Content-Type", "").split(";")[0].lower().strip()
    if kind != "text/event-stream":
        body = response.read(LIMIT + 1)
        if len(body) > LIMIT:
            raise ValueError("size")
        return body, json.loads(body) if body else {}
    raw, event = bytearray(), []
    while len(raw) < LIMIT:
        line = response.readline(LIMIT - len(raw))
        if not line:
            break
        raw.extend(line)
        if line.startswith(b"data:"):
            event.append(line[5:].lstrip().rstrip(b"\n\r"))
        if not line.strip() and event:
            msg = json.loads(b"\n".join(event))
            if msg.get("id") == request_id and ("result" in msg or "error" in msg):
                return bytes(raw), msg
            event.clear()
    raise ValueError("incomplete stream")


def normalized(obj):
    return json.dumps(obj, sort_keys=True, allow_nan=False, separators=(",", ":"))


class State:
    def __init__(self, url, token, cases):
        self.target = endpoint(url)
        self.token = token
        self.session = None
        self.cases = cases
        self.route = "/" + secrets.token_urlsafe(32)
        self.lock = threading.Lock()
        self.tools = {}
        self.pages = 0
        self.more = False
        self.calls = 0
        self.events = []
        self.problem = None
        self.protocol = None
        self.initialized = False

    def authorize(self, msg):
        method = msg.get("method")
        if method in DISCOVERY:
            return
        if method != "tools/call" or self.calls >= len(self.cases):
            raise PermissionError("unplanned")
        test = self.cases[self.calls]
        params = msg.get("params") or {}
        if params.get("name") != test["tool"] or normalized(
            params.get("arguments", {})
        ) != normalized(test["args"]):
            raise PermissionError("unplanned")
        if self.more or not self.tools.get(test["tool"]):
            raise PermissionError("read_only_hint_required")
        self.calls += 1

    def observe(self, method, reply):
        result = reply.get("result") or {}
        if method == "initialize":
            self.initialized = True
            value = result.get("protocolVersion", "")
            if value in {"2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"}:
                self.protocol = value
        if method == "tools/list" and "tools" in result:
            self.pages += 1
            self.more = bool(result.get("nextCursor"))
            for t in result["tools"]:
                hints = t.get("annotations") or {}
                safe = (
                    hints.get("readOnlyHint") is True
                    and hints.get("destructiveHint") is not True
                )
                self.tools[t["name"]] = safe and self.tools.get(t["name"], True)

    def relay(self, handler, msg, body):
        method = msg["method"]
        self.authorize(msg)
        if len(self.events) >= 100:
            raise ValueError("request limit")
        u = self.target
        headers = {
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
        }
        for key in ("Mcp-Session-Id", "MCP-Protocol-Version"):
            if key in handler.headers:
                headers[key] = handler.headers[key]
        if self.token:
            headers["Authorization"] = "Bearer " + self.token
        transport = (
            http.client.HTTPSConnection
            if u.scheme == "https"
            else http.client.HTTPConnection
        )
        started = time.monotonic()
        conn = transport(u.hostname, u.port, timeout=12)
        try:
            conn.request("POST", u.path or "/", body, headers)
            response = conn.getresponse()
            self.events.append({"method": method, "status": response.status,
                                "headers_ms": round((time.monotonic()-started)*1000)})
            if not 200 <= response.status < 300:
                if method in {"initialize", "tools/list", "tools/call"}:
                    self.problem = f"http_{response.status}"
                return handler.send(response.status)
            data, reply = packet(response, msg.get("id"))
            if method == "initialize":
                self.session = response.getheader("Mcp-Session-Id")
            self.observe(method, reply)
            passed = {
                key: response.getheader(key)
                for key in ("Content-Type", "Mcp-Session-Id")
                if response.getheader(key)
            }
            handler.send(response.status, data, passed)
        finally:
            conn.close()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send(self, code, data=b"", headers=None):
        self.send_response(code)
        for key, value in (headers or {}).items():
            self.send_header(key, value)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        self.send(405)

    def do_DELETE(self):
        state = self.server.state
        if (
            self.path != state.route
            or "Origin" in self.headers
            or not state.session
            or self.headers.get("Mcp-Session-Id") != state.session
        ):
            return self.send(405)
        with state.lock:
            u = state.target
            transport = (
                http.client.HTTPSConnection
                if u.scheme == "https"
                else http.client.HTTPConnection
            )
            conn = transport(u.hostname, u.port, timeout=5)
            headers = {"Mcp-Session-Id": state.session}
            if state.protocol:
                headers["MCP-Protocol-Version"] = state.protocol
            if state.token:
                headers["Authorization"] = "Bearer " + state.token
            try:
                conn.request("DELETE", u.path or "/", headers=headers)
                self.send(conn.getresponse().status)
            finally:
                conn.close()

    def do_POST(self):
        state = self.server.state
        if (
            self.path != state.route
            or "Origin" in self.headers
            or self.headers.get("Host") != f"127.0.0.1:{self.server.server_port}"
        ):
            return self.send(403)
        msg = None
        try:
            size = int(self.headers.get("Content-Length", "-1"))
            if not 0 < size <= LIMIT:
                return self.send(413)
            data = self.rfile.read(size)
            msg = json.loads(data)
            with state.lock:
                state.relay(self, msg, data)
        except PermissionError:
            state.problem = "blocked_request"
            self.send(403)
        except Exception as error:
            if isinstance(error, ssl.SSLCertVerificationError):
                kind = "certificate"
            elif isinstance(error, ssl.SSLError):
                kind = "tls"
            elif isinstance(error, TimeoutError):
                kind = "timeout"
            elif isinstance(error, OSError):
                kind = "network"
            elif isinstance(error, (ValueError, TypeError, KeyError, AttributeError)):
                kind = "format"
            else:
                kind = "transport_or_format"
            method = msg.get("method") if isinstance(msg, dict) else None
            safe = method if isinstance(method,str) and method in DISCOVERY | {"tools/call"} else "invalid"
            state.events.append({"method": safe, "error": kind})
            state.problem = kind
            self.send(502)


class QuietServer(ThreadingHTTPServer):
    def handle_error(self, *args):
        pass


@contextmanager
def listening(handler, state):
    with QuietServer(("127.0.0.1", 0), handler) as server:
        server.state = state
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}"
        finally:
            server.shutdown()
            thread.join()
