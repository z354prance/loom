"""Lightweight built-in MCP (Streamable HTTP / JSON-RPC 2.0) client."""

import json
import re
from typing import Any

import httpx

from ..db import get_all_settings


def _slug(text: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9]+", "_", text.strip().lower()).strip("_")
    return cleaned[:20] or "tool"


def _mcp_tool_name(server: dict[str, Any], tool_name: str) -> str:
    srv = _slug(server.get("name") or server.get("id") or "srv")
    tl = _slug(tool_name)
    return f"mcp__{srv}__{tl}"[:64]


def _parse_rpc_response(resp: httpx.Response) -> dict[str, Any]:
    ctype = (resp.headers.get("content-type") or "").lower()
    if "text/event-stream" in ctype:
        last_obj: dict[str, Any] = {}
        for line in resp.text.splitlines():
            if line.startswith("data:"):
                raw = line[5:].strip()
                if not raw or raw == "[DONE]":
                    continue
                try:
                    last_obj = json.loads(raw)
                except json.JSONDecodeError:
                    pass
        return last_obj
    return resp.json()


async def _rpc_call(
    client: httpx.AsyncClient,
    url: str,
    api_key: str,
    method: str,
    params: dict[str, Any] | None = None,
    session_id: str | None = None,
    req_id: int = 1,
) -> tuple[dict[str, Any], str | None]:
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json, text/event-stream",
    }
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    if session_id:
        headers["Mcp-Session-Id"] = session_id

    payload: dict[str, Any] = {"jsonrpc": "2.0", "id": req_id, "method": method}
    if params is not None:
        payload["params"] = params

    resp = await client.post(url, headers=headers, json=payload)
    resp.raise_for_status()
    new_session = resp.headers.get("mcp-session-id") or resp.headers.get("Mcp-Session-Id") or session_id
    return _parse_rpc_response(resp), new_session


async def sync_server_tools(server: dict[str, Any]) -> tuple[list[dict[str, Any]], str | None]:
    """Initialize an MCP HTTP server and fetch its tools/list."""
    url = str(server.get("url", "")).strip()
    api_key = str(server.get("api_key", "")).strip()
    if not url:
        return [], "Server URL is empty"

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            _, sid = await _rpc_call(
                client,
                url,
                api_key,
                "initialize",
                {
                    "protocolVersion": "2024-11-05",
                    "capabilities": {},
                    "clientInfo": {"name": "loom", "version": "1.6"},
                },
                req_id=1,
            )
            data, _ = await _rpc_call(client, url, api_key, "tools/list", {}, session_id=sid, req_id=2)
            if "error" in data:
                err_msg = (data["error"] or {}).get("message") or str(data["error"])
                return [], err_msg
            tools = (data.get("result") or {}).get("tools") or []
            cleaned = [
                {
                    "name": t.get("name", ""),
                    "description": t.get("description", ""),
                    "inputSchema": t.get("inputSchema") or {"type": "object", "properties": {}},
                }
                for t in tools
                if t.get("name")
            ]
            return cleaned, None
    except Exception as exc:
        return [], str(exc)


def get_cached_openai_tools() -> list[dict[str, Any]]:
    """Return OpenAI tool definitions for all enabled MCP servers."""
    servers = get_all_settings().get("mcp_servers") or []
    defs: list[dict[str, Any]] = []
    for srv in servers:
        if not srv.get("enabled", True):
            continue
        srv_name = srv.get("name") or "MCP"
        for t in srv.get("tools") or []:
            tname = t.get("name")
            if not tname:
                continue
            defs.append(
                {
                    "type": "function",
                    "function": {
                        "name": _mcp_tool_name(srv, tname),
                        "description": f"[MCP: {srv_name}] {t.get('description', '')}"[:500],
                        "parameters": t.get("inputSchema") or {"type": "object", "properties": {}},
                    },
                }
            )
    return defs


async def call_mcp_tool(full_tool_name: str, arguments: dict[str, Any]) -> str:
    """Invoke a remote MCP tool via JSON-RPC tools/call."""
    servers = get_all_settings().get("mcp_servers") or []
    for srv in servers:
        if not srv.get("enabled", True):
            continue
        for t in srv.get("tools") or []:
            tname = t.get("name", "")
            if _mcp_tool_name(srv, tname) == full_tool_name:
                url = str(srv.get("url", "")).strip()
                api_key = str(srv.get("api_key", "")).strip()
                try:
                    async with httpx.AsyncClient(timeout=45.0) as client:
                        _, sid = await _rpc_call(
                            client,
                            url,
                            api_key,
                            "initialize",
                            {
                                "protocolVersion": "2024-11-05",
                                "capabilities": {},
                                "clientInfo": {"name": "loom", "version": "1.6"},
                            },
                            req_id=1,
                        )
                        data, _ = await _rpc_call(
                            client,
                            url,
                            api_key,
                            "tools/call",
                            {"name": tname, "arguments": arguments},
                            session_id=sid,
                            req_id=2,
                        )
                    if "error" in data:
                        return f"MCP error: {(data['error'] or {}).get('message') or data['error']}"
                    result = data.get("result") or {}
                    content = result.get("content")
                    if isinstance(content, list):
                        texts = [str(c.get("text", "")) for c in content if isinstance(c, dict) and c.get("text")]
                        if texts:
                            return "\n".join(texts)
                    return json.dumps(result)
                except Exception as exc:
                    return f"MCP call failed: {exc}"
    return f"MCP tool '{full_tool_name}' not found or disabled."
