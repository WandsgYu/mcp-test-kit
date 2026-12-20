"""Two pages of inventory tools and four deterministic read-only cases."""

import json
import sys
from pathlib import Path

REGIONS = [f"仓库-{n:03}" for n in range(1, 129)]
TOOLS = [
    {
        "name": "inventory",
        "description": "查询仓库的可售库存，省略数量时仅返回第一条。",
        "inputSchema": {
            "type": "object",
            "properties": {
                "region": {"type": "string", "enum": REGIONS},
                "limit": {"type": "integer", "default": 1},
            },
            "required": ["region"],
            "additionalProperties": False,
        },
    },
    {
        "name": "returns",
        "description": "查看退货数量。",
        "inputSchema": {"type": "object", "properties": {}},
    },
]
CASES = [
    ("inventory", {"region": REGIONS[-1]}),
    ("returns", {}),
    ("inventory", {"region": REGIONS[0], "limit": 0}),
    ("inventory", {"region": "仓库-999"}),
]


def reply(req, variant):
    method, params = req["method"], req.get("params", {})
    if method == "initialize":
        return {
            "protocolVersion": params["protocolVersion"],
            "capabilities": {"tools": {}},
            "serverInfo": {"name": "catalog", "version": "1"},
        }
    if method == "tools/list":
        if params.get("cursor") == "page2":
            return {"tools": TOOLS[1:]}
        return {"tools": TOOLS[:1], "nextCursor": "page2"}
    if method == "tools/call":
        args = params.get("arguments", {})
        if params["name"] == "returns":
            code, message = "RETURNS", "退货数量为 2"
        elif args.get("region") not in REGIONS:
            code, message = "UNKNOWN_REGION", "仓库不存在"
        elif args.get("limit", 1) < 1:
            code, message = "LIMIT_TOO_LOW", "数量必须大于零"
        else:
            code, message = "INVENTORY", "可售库存为 42"
        structured = {"code": code}
        if variant == "aligned":
            structured["message"] = message
            if code in {"RETURNS", "INVENTORY"}:
                structured["count"] = 2 if code == "RETURNS" else 42
            message = json.dumps(structured, ensure_ascii=False, separators=(",", ":"))
        return {
            "content": [{"type": "text", "text": message}],
            "structuredContent": structured,
            "isError": code in {"LIMIT_TOO_LOW", "UNKNOWN_REGION"},
        }
    return {}


if __name__ == "__main__":
    for line in sys.stdin:
        req = json.loads(line)
        method = req["method"]
        answer = reply(req, sys.argv[2])
        if method in {"initialize", "tools/list", "tools/call"}:
            data = req.get("params", {})
            entry = {"method": method}
            for key in ["protocolVersion", "cursor", "name", "arguments"]:
                if key in data:
                    entry[key] = data[key]
            if method == "tools/call":
                entry["result"] = answer
            with Path(sys.argv[1]).open("a", encoding="utf-8") as f:
                print(json.dumps(entry, ensure_ascii=False), file=f)
        if "id" in req:
            print(
                json.dumps({"jsonrpc": "2.0", "id": req["id"], "result": answer}),
                flush=True,
            )
