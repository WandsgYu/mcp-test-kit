"""Serve scripted Messages API events on a random loopback port."""

import json
import threading
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from catalog import CASES


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        data = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if not self.path.startswith("/v1/messages?") and self.path != "/v1/messages":
            self.send_error(404)
            return
        self.server.requests += 1
        results = [
            block
            for m in data["messages"]
            if isinstance(m["content"], list)
            for block in m["content"]
            if block.get("type") == "tool_result"
        ]
        self.server.results = results
        n = len(results)
        for t in data.get("tools", []):
            name = t.get("name", "")
            if name.startswith("mcp__lab__"):
                self.server.catalog[name.removeprefix("mcp__lab__")] = t
        msg = {
            "id": f"msg_lab{n}",
            "model": data["model"],
            "type": "message",
            "role": "assistant",
            "content": [],
            "stop_reason": None,
            "stop_sequence": None,
            "usage": {"input_tokens": 1, "output_tokens": 1},
        }
        if n < len(CASES) and self.server.requests <= len(CASES):
            name, arguments = CASES[n]
            tool = "mcp__lab__" + name
            block = {
                "type": "tool_use",
                "id": f"toolu_lab{n}",
                "name": tool,
                "input": {},
            }
            delta = {
                "type": "input_json_delta",
                "partial_json": json.dumps(arguments),
            }
            reason = "tool_use"
        else:
            block = {"type": "text", "text": ""}
            delta = {"type": "text_delta", "text": "Done"}
            reason = "end_turn"
        events = [
            {"type": "message_start", "message": msg},
            {"type": "content_block_start", "index": 0, "content_block": block},
            {"type": "content_block_delta", "index": 0, "delta": delta},
            {"type": "content_block_stop", "index": 0},
            {
                "type": "message_delta",
                "delta": {"stop_reason": reason, "stop_sequence": None},
                "usage": msg["usage"],
            },
            {"type": "message_stop"},
        ]
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        for event in events:
            self.wfile.write(
                f"event: {event['type']}\ndata: {json.dumps(event)}\n\n".encode()
            )


@contextmanager
def scripted_model():
    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        server.requests = 0
        server.results = []
        server.catalog = {}
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield server
        finally:
            server.shutdown()
            thread.join()
