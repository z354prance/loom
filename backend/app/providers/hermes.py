"""Thin OpenAI-compatible SSE client for Hermes Agent (:8642/v1)."""

import json
import os
import time
from collections.abc import AsyncIterator
from typing import Any
from urllib.parse import quote, urlparse

from fastapi import HTTPException
import httpx

from ..config import DEFAULT_HERMES_URL
from ..db import get_all_settings

_CAP_CACHE_TTL_S = 30.0
_cap_cache: dict[str, tuple[float, dict[str, Any]]] = {}


def clear_capabilities_cache() -> None:
    """Clear cached Hermes /v1/capabilities probes."""
    _cap_cache.clear()


def _resolve_endpoint_url(base: str, template: str, run_id: str) -> str:
    """Resolve a gateway endpoint template (absolute or /v1/...) against base URL."""
    safe_id = quote(str(run_id), safe="")
    path = template.replace("{run_id}", safe_id)
    if path.startswith("http://") or path.startswith("https://"):
        return path
    parsed = urlparse(base)
    origin = f"{parsed.scheme}://{parsed.netloc}" if parsed.scheme and parsed.netloc else base
    if path.startswith("/"):
        return f"{origin}{path}"
    return f"{base}/{path}"


def _read_flag(data: dict[str, Any], key: str) -> bool:
    if data.get(key) is True:
        return True
    for nested_key in ("features", "capabilities", "flags"):
        nested = data.get(nested_key)
        if isinstance(nested, dict) and nested.get(key) is True:
            return True
    return False


def _extract_endpoint_path(endpoints: dict[str, Any], key: str) -> str:
    """Extract endpoint path from either a string or Hermes's {'method': ..., 'path': ...} object."""
    val = endpoints.get(key)
    if isinstance(val, dict):
        return str(val.get("path") or "").strip()
    if isinstance(val, str):
        return val.strip()
    return ""


async def fetch_capabilities(force: bool = False) -> dict[str, Any]:
    """Probe GET {base}/capabilities and return normalized feature flags & endpoint templates."""
    settings = get_all_settings()
    base = _base_url(settings)
    api_key = str(settings.get("hermes_api_key") or "").strip()

    now = time.monotonic()
    if not force:
        cached = _cap_cache.get(base)
        if cached and (now - cached[0]) < _CAP_CACHE_TTL_S:
            return cached[1]

    default_caps: dict[str, Any] = {
        "supported": False,
        "runs_sse": False,
        "run_events_template": "",
        "run_approval_template": "",
        "tool_progress_events": False,
    }
    try:
        async with httpx.AsyncClient(timeout=3.0) as client:
            resp = await client.get(f"{base}/capabilities", headers=_headers(api_key))
            if resp.status_code != 200:
                _cap_cache[base] = (now, default_caps)
                return default_caps
            data = resp.json()
            if not isinstance(data, dict):
                _cap_cache[base] = (now, default_caps)
                return default_caps

            endpoints = data.get("endpoints") if isinstance(data.get("endpoints"), dict) else {}
            run_approval_tpl = _extract_endpoint_path(endpoints, "run_approval")
            run_events_tpl = _extract_endpoint_path(endpoints, "run_events")
            approval_events = _read_flag(data, "approval_events")
            run_approval_response = _read_flag(data, "run_approval_response")
            runs_sse = _read_flag(data, "run_events_sse") and bool(run_events_tpl)
            tool_progress = _read_flag(data, "tool_progress_events")

            result = {
                "supported": bool(approval_events and run_approval_response and run_approval_tpl),
                "runs_sse": runs_sse,
                "run_events_template": run_events_tpl,
                "run_approval_template": run_approval_tpl,
                "tool_progress_events": tool_progress,
            }
            _cap_cache[base] = (now, result)
            return result
    except Exception:
        _cap_cache[base] = (now, default_caps)
        return default_caps


def _extract_approval_request(chunk: dict[str, Any], fallback_run_id: str = "") -> dict[str, Any] | None:
    """Extract redacted approval.request fields verbatim. Never logs command or payload."""
    run_env = chunk.get("run") if isinstance(chunk.get("run"), dict) else {}
    data = chunk.get("data") if isinstance(chunk.get("data"), dict) else chunk
    approval_obj = data.get("approval") if isinstance(data.get("approval"), dict) else {}

    run_id = str(
        run_env.get("id")
        or run_env.get("run_id")
        or data.get("run_id")
        or chunk.get("run_id")
        or fallback_run_id
        or ""
    ).strip()
    request_id = str(
        data.get("request_id")
        or data.get("prompt_id")
        or approval_obj.get("request_id")
        or approval_obj.get("prompt_id")
        or run_env.get("request_id")
        or run_env.get("prompt_id")
        or chunk.get("request_id")
        or chunk.get("prompt_id")
        or ""
    ).strip()
    exec_gen = run_env.get("execution_generation")
    if exec_gen is None:
        exec_gen = data.get("execution_generation")
    if exec_gen is None:
        exec_gen = approval_obj.get("execution_generation")
    if exec_gen is None:
        exec_gen = chunk.get("execution_generation")

    if not run_id or not request_id or exec_gen is None:
        return None

    command = str(
        data.get("command")
        or approval_obj.get("command")
        or chunk.get("command")
        or ""
    )
    description = str(
        data.get("description")
        or approval_obj.get("description")
        or data.get("message")
        or chunk.get("description")
        or "Hermes requested approval for a gated action."
    )
    raw_choices = data.get("choices") or approval_obj.get("choices") or chunk.get("choices")
    choices = (
        [str(c).strip() for c in raw_choices if str(c).strip()]
        if isinstance(raw_choices, list) and raw_choices
        else ["once", "session", "always", "deny"]
    )
    timeout_s = data.get("timeout_s") or approval_obj.get("timeout_s") or chunk.get("timeout_s")
    expires_at = data.get("expires_at") or approval_obj.get("expires_at") or chunk.get("expires_at")
    deadline_at = data.get("deadline_at") or approval_obj.get("deadline_at") or chunk.get("deadline_at")

    out: dict[str, Any] = {
        "type": "approval_request",
        "run_id": run_id,
        "request_id": request_id,
        "execution_generation": exec_gen,
        "command": command,
        "description": description,
        "choices": choices,
    }
    if timeout_s is not None:
        out["timeout_s"] = timeout_s
    if expires_at:
        out["expires_at"] = str(expires_at)
    if deadline_at is not None:
        try:
            out["deadline_at"] = float(deadline_at)
        except (TypeError, ValueError):
            pass
    return out


def _extract_approval_responded(chunk: dict[str, Any], fallback_run_id: str = "") -> dict[str, Any]:
    run_env = chunk.get("run") if isinstance(chunk.get("run"), dict) else {}
    data = chunk.get("data") if isinstance(chunk.get("data"), dict) else chunk
    return {
        "type": "approval_responded",
        "run_id": str(run_env.get("id") or run_env.get("run_id") or data.get("run_id") or fallback_run_id or ""),
        "request_id": str(data.get("request_id") or chunk.get("request_id") or ""),
        "choice": str(data.get("choice") or chunk.get("choice") or ""),
        "resolved": bool(data.get("resolved", chunk.get("resolved", True))),
    }


async def submit_approval(
    run_id: str,
    request_id: str,
    execution_generation: int | str,
    choice: str,
) -> dict[str, Any]:
    """Answer a pending Hermes approval prompt verbatim. Never logs command or payload."""
    caps = await fetch_capabilities()
    if not caps.get("supported"):
        raise HTTPException(
            status_code=400,
            detail="Hermes gateway does not advertise approval response support",
        )

    settings = get_all_settings()
    base = _base_url(settings)
    api_key = str(settings.get("hermes_api_key") or "").strip()
    url = _resolve_endpoint_url(base, caps["run_approval_template"], run_id)

    payload = {
        "request_id": request_id,
        "execution_generation": execution_generation,
        "choice": choice,
    }

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(url, headers=_headers(api_key), json=payload)
    except Exception:
        raise HTTPException(status_code=502, detail="Could not reach Hermes approval endpoint")

    if resp.status_code == 409:
        raise HTTPException(status_code=409, detail="This approval prompt expired.")

    if resp.status_code == 400:
        detail = "Invalid approval request or choice."
        try:
            body = resp.json()
            if isinstance(body, dict):
                err = body.get("error")
                if isinstance(err, dict) and err.get("message"):
                    detail = str(err["message"])
                elif body.get("detail"):
                    detail = str(body["detail"])
                elif body.get("message"):
                    detail = str(body["message"])
        except Exception:
            pass
        raise HTTPException(status_code=400, detail=detail)

    if resp.status_code >= 400:
        raise HTTPException(status_code=502, detail=f"Hermes approval error (HTTP {resp.status_code})")

    try:
        data = resp.json()
        return data if isinstance(data, dict) else {"run_id": run_id, "request_id": request_id, "choice": choice, "resolved": True}
    except Exception:
        return {"run_id": run_id, "request_id": request_id, "choice": choice, "resolved": True}


def _base_url(settings: dict[str, Any]) -> str:
    return (settings.get("hermes_url") or DEFAULT_HERMES_URL).rstrip("/")


def _headers(api_key: str, session_id: str | None = None) -> dict[str, str]:
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    if session_id:
        headers["X-Session-Id"] = f"loom-{session_id}"
        headers["X-Hermes-Session-Id"] = f"loom-{session_id}"
    return headers


def _format_tool_args(raw_args: Any) -> str:
    """Extract a crisp 1-line preview from JSON tool arguments."""
    if not raw_args:
        return ""
    parsed: Any = raw_args
    if isinstance(raw_args, str):
        stripped = raw_args.strip()
        if not stripped:
            return ""
        try:
            parsed = json.loads(stripped)
        except json.JSONDecodeError:
            return stripped.replace("\n", " ")[:75]
    if isinstance(parsed, dict):
        vals: list[str] = []
        for v in parsed.values():
            if isinstance(v, str) and v.strip():
                vals.append(v.strip().replace("\n", " "))
            elif isinstance(v, (int, float, bool)):
                vals.append(str(v))
            if len(vals) >= 2:
                break
        return ", ".join(vals)[:75]
    return str(parsed).replace("\n", " ")[:75]


async def check_health() -> dict[str, Any]:
    """Ping Hermes /models endpoint and return connectivity, latency, and available models."""
    settings = get_all_settings()
    base = _base_url(settings)
    api_key = str(settings.get("hermes_api_key") or "").strip()
    default_model = str(settings.get("hermes_default_model") or "").strip()
    start = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=3.0) as client:
            resp = await client.get(f"{base}/models", headers=_headers(api_key))
            resp.raise_for_status()
            ms = int((time.perf_counter() - start) * 1000)
            data = resp.json()
            models = [m.get("id") for m in data.get("data", []) if isinstance(m, dict) and m.get("id")]
            caps = await fetch_capabilities()
            return {
                "online": True,
                "latency_ms": ms,
                "models": models[:50],
                "default_model": default_model or (models[0] if models else "hermes-agent"),
                "approvals_supported": bool(caps.get("supported")),
            }
    except Exception as exc:
        return {
            "online": False,
            "latency_ms": None,
            "models": [],
            "default_model": default_model or "hermes-agent",
            "approvals_supported": False,
            "error": str(exc),
        }


async def _resolve_model(client: httpx.AsyncClient, base: str, api_key: str, explicit: str, configured_default: str) -> str:
    if explicit.strip():
        return explicit.strip()
    if configured_default.strip():
        return configured_default.strip()
    try:
        resp = await client.get(f"{base}/models", headers=_headers(api_key), timeout=3.0)
        if resp.status_code == 200:
            models = [m.get("id") for m in resp.json().get("data", []) if isinstance(m, dict) and m.get("id")]
            if models:
                return models[0]
    except Exception:
        pass
    return "hermes-agent"


async def chat_completion_stream(
    messages: list[dict[str, Any]],
    model: str = "",
    session_id: str = "",
    timeout: float = 180.0,
) -> AsyncIterator[dict[str, Any]]:
    """Fallback SSE stream against Hermes /v1/chat/completions."""
    settings = get_all_settings()
    base = _base_url(settings)
    api_key = str(settings.get("hermes_api_key") or "").strip()
    configured_default = str(settings.get("hermes_default_model") or "").strip()

    content_parts: list[str] = []
    thinking_parts: list[str] = []
    tool_logs: list[dict[str, Any]] = []
    seen_tool_calls: set[str] = set()
    usage: dict[str, Any] = {}
    gen_id = ""

    async with httpx.AsyncClient(timeout=timeout) as client:
        chosen_model = await _resolve_model(client, base, api_key, model, configured_default)
        actual_model = chosen_model

        payload: dict[str, Any] = {
            "model": chosen_model,
            "messages": messages,
            "stream": True,
            "stream_options": {"include_usage": True},
        }
        if session_id:
            payload["user"] = f"loom-{session_id}"

        yield {"type": "route", "model": chosen_model}

        async with client.stream(
            "POST",
            f"{base}/chat/completions",
            headers=_headers(api_key, session_id or None),
            json=payload,
        ) as resp:
            if resp.status_code >= 400:
                detail = (await resp.aread()).decode("utf-8", errors="replace")[:300]
                raise RuntimeError(f"Hermes HTTP {resp.status_code}: {detail}")

            async for line in resp.aiter_lines():
                if not line or not line.startswith("data:"):
                    continue
                raw = line[5:].strip()
                if raw == "[DONE]":
                    break
                try:
                    chunk = json.loads(raw)
                except json.JSONDecodeError:
                    continue
                if not isinstance(chunk, dict):
                    continue
                if chunk.get("error"):
                    err = chunk["error"]
                    err_msg = err.get("message") if isinstance(err, dict) else str(err)
                    raise RuntimeError(f"Hermes error: {err_msg}")
                if chunk.get("id"):
                    gen_id = str(chunk["id"])
                if chunk.get("model"):
                    actual_model = str(chunk["model"])
                if isinstance(chunk.get("usage"), dict):
                    usage = chunk["usage"]
                choices = chunk.get("choices")
                if not isinstance(choices, list) or not choices or not isinstance(choices[0], dict):
                    continue
                delta = choices[0].get("delta")
                if not isinstance(delta, dict):
                    continue
                reasoning_delta = delta.get("reasoning_content")
                if reasoning_delta:
                    thinking_parts.append(str(reasoning_delta))
                    yield {"type": "thinking", "content": str(reasoning_delta)}
                tc_list = delta.get("tool_calls")
                if isinstance(tc_list, list):
                    for tc in tc_list:
                        if not isinstance(tc, dict):
                            continue
                        fn = tc.get("function")
                        fn_name = fn.get("name") if isinstance(fn, dict) else None
                        tc_key = str(tc.get("id") or tc.get("index") or fn_name or "")
                        if fn_name and tc_key not in seen_tool_calls:
                            seen_tool_calls.add(tc_key)
                            clean_name = str(fn_name).strip()
                            if clean_name:
                                tool_logs.append({"name": clean_name, "summary": "", "raw": ""})
                                yield {"type": "tool_start", "id": tc_key, "name": clean_name, "args": ""}
                text_delta = delta.get("content")
                if text_delta:
                    content_parts.append(str(text_delta))
                    yield {"type": "delta", "content": str(text_delta)}

    prompt_toks = int(usage.get("prompt_tokens") or 0)
    details = usage.get("prompt_tokens_details")
    cached_toks = int(details.get("cached_tokens") or 0) if isinstance(details, dict) else 0
    comp_toks = int(usage.get("completion_tokens") or 0)
    cost_usd = float(usage.get("cost") or 0.0)
    cached_pct = int((cached_toks / prompt_toks) * 100) if prompt_toks > 0 else 0

    yield {
        "type": "done",
        "response_id": "",
        "generation_id": gen_id,
        "model": actual_model,
        "content": "".join(content_parts),
        "thinking": "".join(thinking_parts),
        "tool_logs": tool_logs,
        "prompt_tokens": prompt_toks,
        "cached_tokens": cached_toks,
        "completion_tokens": comp_toks,
        "cached_pct": cached_pct,
        "cost_usd": cost_usd,
    }


async def runs_stream(
    input_content: Any,
    model: str = "",
    previous_response_id: str = "",
    session_id: str = "",
    caps: dict[str, Any] | None = None,
) -> AsyncIterator[dict[str, Any]]:
    """Start a Hermes run via POST /v1/runs and stream SSE from GET /v1/runs/{run_id}/events."""
    settings = get_all_settings()
    base = _base_url(settings)
    api_key = str(settings.get("hermes_api_key") or "").strip()
    configured_default = str(settings.get("hermes_default_model") or "").strip()
    ev_template = (caps or {}).get("run_events_template") or "/v1/runs/{run_id}/events"

    content_parts: list[str] = []
    thinking_parts: list[str] = []
    tool_map: dict[str, dict[str, Any]] = {}
    tool_order: list[str] = []
    item_to_call_id: dict[str, str] = {}
    arg_buffers: dict[str, str] = {}
    response_id = ""
    actual_model = ""
    usage: dict[str, Any] = {}

    sse_timeout = httpx.Timeout(connect=10.0, read=None, write=30.0, pool=10.0)
    async with httpx.AsyncClient(timeout=sse_timeout) as client:
        chosen_model = await _resolve_model(client, base, api_key, model, configured_default)
        actual_model = chosen_model

        run_payload: dict[str, Any] = {
            "model": chosen_model,
            "input": input_content,
        }
        if previous_response_id.strip():
            run_payload["previous_response_id"] = previous_response_id.strip()
        if session_id:
            run_payload["user"] = f"loom-{session_id}"

        start_resp = await client.post(
            f"{base}/runs",
            headers=_headers(api_key, session_id or None),
            json=run_payload,
        )
        if start_resp.status_code in (400, 404, 405, 422):
            yield {"type": "_fallback_responses"}
            return
        if start_resp.status_code >= 400:
            detail = start_resp.text[:300]
            raise RuntimeError(f"Hermes HTTP {start_resp.status_code}: {detail}")

        start_data = start_resp.json()
        run_id = str(
            (start_data.get("run_id") or start_data.get("id"))
            if isinstance(start_data, dict)
            else ""
        ).strip()
        if not run_id:
            raise RuntimeError("Hermes /v1/runs did not return a run_id")

        yield {"type": "route", "model": chosen_model}

        events_url = _resolve_endpoint_url(base, ev_template, run_id)
        ev_headers = {**_headers(api_key, session_id or None), "Accept": "text/event-stream"}
        current_event = ""
        async with client.stream("GET", events_url, headers=ev_headers) as resp:
            if resp.status_code >= 400:
                detail = (await resp.aread()).decode("utf-8", errors="replace")[:300]
                raise RuntimeError(f"Hermes run events HTTP {resp.status_code}: {detail}")

            async for line in resp.aiter_lines():
                if not line:
                    current_event = ""
                    continue
                if line.startswith("event:"):
                    current_event = line[6:].strip()
                    continue
                if not line.startswith("data:"):
                    continue
                raw = line[5:].strip()
                if not raw or raw == "[DONE]":
                    continue
                try:
                    chunk = json.loads(raw)
                except json.JSONDecodeError:
                    continue
                if not isinstance(chunk, dict):
                    continue

                ev_type = str(current_event or chunk.get("type") or chunk.get("event") or "")
                run_env = chunk.get("run") if isinstance(chunk.get("run"), dict) else {}
                data = chunk.get("data") if isinstance(chunk.get("data"), dict) else chunk

                if ev_type == "approval.request" or chunk.get("type") == "approval.request":
                    req_ev = _extract_approval_request(chunk, fallback_run_id=run_id)
                    if req_ev:
                        yield req_ev
                    continue

                if (
                    ev_type in ("approval.responded", "approval.resolved", "approval.expired", "approval.settled")
                    or chunk.get("type") in ("approval.responded", "approval.resolved", "approval.expired", "approval.settled")
                    or chunk.get("event") in ("approval.responded", "approval.resolved", "approval.expired", "approval.settled")
                ):
                    yield _extract_approval_responded(chunk, fallback_run_id=run_id)
                    continue

                if ev_type in ("error", "run.failed", "response.failed"):
                    err = data.get("error") or chunk.get("error") or run_env.get("error")
                    err_msg = err.get("message") if isinstance(err, dict) else str(err or "Run failed")
                    raise RuntimeError(f"Hermes error: {err_msg}")

                if ev_type in ("response.reasoning_summary_text.delta", "response.reasoning_text.delta", "response.reasoning.delta", "reasoning.delta", "thinking.delta"):
                    delta = data.get("delta") or data.get("content") or chunk.get("delta")
                    if delta:
                        s = str(delta)
                        thinking_parts.append(s)
                        yield {"type": "thinking", "content": s}
                    continue

                if ev_type in ("response.output_text.delta", "message.delta", "text.delta", "output.delta", "delta"):
                    delta = data.get("delta") or data.get("text") or data.get("content") or chunk.get("delta")
                    if delta:
                        s = str(delta)
                        content_parts.append(s)
                        yield {"type": "delta", "content": s}
                    continue

                if ev_type in ("tool.start", "tool.started", "tool.progress", "tool_progress", "response.output_item.added"):
                    item = data.get("item") if isinstance(data.get("item"), dict) else data
                    itype = item.get("type")
                    if ev_type == "response.output_item.added" and itype and itype != "function_call":
                        continue
                    item_id = str(item.get("id") or "")
                    call_id = str(item.get("call_id") or item_id or f"call_{len(tool_order)}")
                    name = str(item.get("name") or item.get("tool") or item.get("tool_name") or "tool").strip()
                    if item_id:
                        item_to_call_id[item_id] = call_id
                    raw_args = (
                        item.get("arguments")
                        or item.get("args")
                        or item.get("preview")
                        or item.get("summary")
                        or item.get("input")
                        or item.get("params")
                        or item.get("command")
                        or item.get("detail")
                        or item.get("message")
                        or data.get("preview")
                        or data.get("summary")
                        or data.get("command")
                        or ""
                    )
                    if isinstance(raw_args, str) and raw_args:
                        arg_buffers[call_id] = raw_args
                    args_preview = _format_tool_args(raw_args)
                    if call_id not in tool_map:
                        tool_map[call_id] = {
                            "id": call_id,
                            "name": name,
                            "summary": args_preview,
                            "raw": "",
                            "started_at": time.perf_counter(),
                            "duration_s": None,
                        }
                        tool_order.append(call_id)
                        yield {"type": "tool_start", "id": call_id, "name": name, "args": args_preview}
                    else:
                        if args_preview:
                            tool_map[call_id]["summary"] = args_preview
                        yield {"type": "tool_update", "id": call_id, "name": tool_map[call_id]["name"], "args": tool_map[call_id]["summary"]}
                    continue

                if ev_type in ("response.function_call_arguments.delta", "response.function_call_arguments.done"):
                    item_id = str(data.get("item_id") or chunk.get("item_id") or "")
                    call_id = str(data.get("call_id") or chunk.get("call_id") or item_to_call_id.get(item_id) or item_id)
                    if call_id and call_id in tool_map:
                        if ev_type.endswith(".done") and data.get("arguments") is not None:
                            arg_buffers[call_id] = str(data.get("arguments"))
                        elif data.get("delta") or chunk.get("delta"):
                            arg_buffers[call_id] = arg_buffers.get(call_id, "") + str(data.get("delta") or chunk.get("delta"))
                        preview = _format_tool_args(arg_buffers.get(call_id, ""))
                        if preview != tool_map[call_id]["summary"]:
                            tool_map[call_id]["summary"] = preview
                            yield {
                                "type": "tool_update",
                                "id": call_id,
                                "name": tool_map[call_id]["name"],
                                "args": preview,
                            }
                    continue

                if ev_type == "response.output_item.done":
                    item = data.get("item") if isinstance(data.get("item"), dict) else data
                    if not isinstance(item, dict):
                        continue
                    itype = item.get("type")
                    if itype == "function_call":
                        item_id = str(item.get("id") or "")
                        call_id = str(item.get("call_id") or item_to_call_id.get(item_id) or item_id)
                        name = str(item.get("name") or (tool_map.get(call_id, {}).get("name")) or "tool").strip()
                        if item_id and call_id:
                            item_to_call_id[item_id] = call_id
                        raw_args = item.get("arguments")
                        if raw_args is not None and raw_args != "":
                            arg_buffers[call_id] = str(raw_args) if not isinstance(raw_args, dict) else json.dumps(raw_args)
                        preview = _format_tool_args(arg_buffers.get(call_id, ""))
                        if call_id not in tool_map:
                            tool_map[call_id] = {
                                "id": call_id,
                                "name": name,
                                "summary": preview,
                                "raw": "",
                                "started_at": time.perf_counter(),
                                "duration_s": None,
                            }
                            tool_order.append(call_id)
                            yield {"type": "tool_start", "id": call_id, "name": name, "args": preview}
                        else:
                            if preview:
                                tool_map[call_id]["summary"] = preview
                            yield {"type": "tool_update", "id": call_id, "name": name, "args": tool_map[call_id]["summary"]}
                    elif itype == "function_call_output":
                        call_id = str(item.get("call_id") or item_to_call_id.get(str(item.get("id") or "")) or "")
                        if call_id and call_id in tool_map:
                            entry = tool_map[call_id]
                            dur = round(max(0.0, time.perf_counter() - float(entry["started_at"])), 1)
                            entry["duration_s"] = dur
                            out_val = item.get("output")
                            if out_val is not None:
                                entry["raw"] = (str(out_val) if not isinstance(out_val, dict) else json.dumps(out_val))[:4000]
                            yield {
                                "type": "tool_done",
                                "id": call_id,
                                "name": entry["name"],
                                "args": entry["summary"],
                                "duration_s": dur,
                            }
                    continue

                if ev_type in ("tool.done", "tool.completed", "tool.finished", "tool.result"):
                    call_id = str(data.get("call_id") or data.get("id") or "")
                    if call_id and call_id in tool_map:
                        entry = tool_map[call_id]
                        dur = round(max(0.0, time.perf_counter() - float(entry["started_at"])), 1)
                        entry["duration_s"] = dur
                        out_val = data.get("output") or data.get("result")
                        if out_val is not None:
                            entry["raw"] = (str(out_val) if not isinstance(out_val, dict) else json.dumps(out_val))[:4000]
                        yield {
                            "type": "tool_done",
                            "id": call_id,
                            "name": entry["name"],
                            "args": entry["summary"],
                            "duration_s": dur,
                        }
                    continue

                if ev_type in ("run.completed", "response.completed", "done"):
                    resp_obj = data.get("response") if isinstance(data.get("response"), dict) else data
                    if resp_obj.get("id"):
                        response_id = str(resp_obj["id"])
                    if resp_obj.get("model"):
                        actual_model = str(resp_obj["model"])
                    if isinstance(resp_obj.get("usage"), dict):
                        usage = resp_obj["usage"]
                    final_out = resp_obj.get("output_text") or resp_obj.get("content")
                    if not content_parts and isinstance(final_out, str) and final_out:
                        content_parts.append(final_out)
                        yield {"type": "delta", "content": final_out}
                    break

        if not content_parts:
            try:
                status_resp = await client.get(f"{base}/runs/{quote(run_id, safe='')}", headers=_headers(api_key))
                if status_resp.status_code == 200:
                    sdata = status_resp.json()
                    if isinstance(sdata, dict):
                        if sdata.get("model"):
                            actual_model = str(sdata["model"])
                        if isinstance(sdata.get("usage"), dict) and not usage:
                            usage = sdata["usage"]
                        fallback_txt = (
                            sdata.get("output_text")
                            or sdata.get("output")
                            or sdata.get("result")
                            or sdata.get("content")
                        )
                        if isinstance(fallback_txt, str) and fallback_txt.strip():
                            content_parts.append(fallback_txt)
                            yield {"type": "delta", "content": fallback_txt}
            except Exception:
                pass

    tool_logs: list[dict[str, Any]] = []
    for cid in tool_order:
        entry = tool_map[cid]
        item_out: dict[str, Any] = {
            "name": entry["name"],
            "summary": entry["summary"],
            "raw": entry["raw"],
        }
        if entry["duration_s"] is not None:
            item_out["duration_s"] = entry["duration_s"]
        tool_logs.append(item_out)

    prompt_toks = int(usage.get("input_tokens") or usage.get("prompt_tokens") or 0)
    details = usage.get("input_tokens_details") or usage.get("prompt_tokens_details")
    cached_toks = int(details.get("cached_tokens") or 0) if isinstance(details, dict) else 0
    comp_toks = int(usage.get("output_tokens") or usage.get("completion_tokens") or 0)
    cost_usd = float(usage.get("cost") or 0.0)
    cached_pct = int((cached_toks / prompt_toks) * 100) if prompt_toks > 0 else 0

    yield {
        "type": "done",
        "response_id": response_id,
        "generation_id": response_id,
        "model": actual_model,
        "content": "".join(content_parts),
        "thinking": "".join(thinking_parts),
        "tool_logs": tool_logs,
        "prompt_tokens": prompt_toks,
        "cached_tokens": cached_toks,
        "completion_tokens": comp_toks,
        "cached_pct": cached_pct,
        "cost_usd": cost_usd,
    }


async def responses_stream(
    input_content: Any,
    fallback_messages: list[dict[str, Any]] | None = None,
    model: str = "",
    previous_response_id: str = "",
    session_id: str = "",
    timeout: float = 180.0,
) -> AsyncIterator[dict[str, Any]]:
    """Probe /v1/capabilities: use /v1/runs + SSE when approvals supported, else /v1/responses."""
    caps = await fetch_capabilities()
    if os.getenv("LOOM_USE_HERMES_RUNS_API", "1") != "0" and caps.get("supported") and caps.get("runs_sse"):
        need_fallback = False
        async for ev in runs_stream(
            input_content=input_content,
            model=model,
            previous_response_id=previous_response_id,
            session_id=session_id,
            caps=caps,
        ):
            if ev.get("type") == "_fallback_responses":
                need_fallback = True
                break
            yield ev
        if not need_fallback:
            return

    settings = get_all_settings()
    base = _base_url(settings)
    api_key = str(settings.get("hermes_api_key") or "").strip()
    configured_default = str(settings.get("hermes_default_model") or "").strip()

    content_parts: list[str] = []
    thinking_parts: list[str] = []
    tool_map: dict[str, dict[str, Any]] = {}
    tool_order: list[str] = []
    item_to_call_id: dict[str, str] = {}
    arg_buffers: dict[str, str] = {}
    response_id = ""
    actual_model = ""
    usage: dict[str, Any] = {}
    fallback_needed = False

    async with httpx.AsyncClient(timeout=timeout) as client:
        chosen_model = await _resolve_model(client, base, api_key, model, configured_default)
        actual_model = chosen_model

        payload: dict[str, Any] = {
            "model": chosen_model,
            "input": input_content,
            "stream": True,
        }
        if previous_response_id.strip():
            payload["previous_response_id"] = previous_response_id.strip()
        if session_id:
            payload["user"] = f"loom-{session_id}"

        yield {"type": "route", "model": chosen_model}

        current_event = ""
        async with client.stream(
            "POST",
            f"{base}/responses",
            headers=_headers(api_key, session_id or None),
            json=payload,
        ) as resp:
            if resp.status_code in (404, 405):
                fallback_needed = True
            elif resp.status_code >= 400:
                detail = (await resp.aread()).decode("utf-8", errors="replace")[:300]
                raise RuntimeError(f"Hermes HTTP {resp.status_code}: {detail}")
            else:
                async for line in resp.aiter_lines():
                    if not line:
                        current_event = ""
                        continue
                    if line.startswith("event:"):
                        current_event = line[6:].strip()
                        continue
                    if not line.startswith("data:"):
                        continue
                    raw = line[5:].strip()
                    if not raw or raw == "[DONE]":
                        continue
                    try:
                        chunk = json.loads(raw)
                    except json.JSONDecodeError:
                        continue
                    if not isinstance(chunk, dict):
                        continue

                    ev_type = str(chunk.get("type") or current_event or "")

                    if ev_type == "approval.request":
                        req_ev = _extract_approval_request(chunk)
                        if req_ev:
                            yield req_ev
                        continue

                    if ev_type in ("approval.responded", "approval.resolved", "approval.expired", "approval.settled"):
                        yield _extract_approval_responded(chunk)
                        continue

                    if ev_type in ("error", "response.failed"):
                        err = chunk.get("error") or (
                            chunk.get("response", {}).get("error")
                            if isinstance(chunk.get("response"), dict)
                            else None
                        )
                        err_msg = err.get("message") if isinstance(err, dict) else str(err or "Unknown error")
                        raise RuntimeError(f"Hermes error: {err_msg}")

                    if ev_type in ("response.created", "response.in_progress"):
                        resp_obj = chunk.get("response")
                        if isinstance(resp_obj, dict):
                            if resp_obj.get("id"):
                                response_id = str(resp_obj["id"])
                            if resp_obj.get("model"):
                                actual_model = str(resp_obj["model"])
                        continue

                    if ev_type == "response.output_item.added":
                        item = chunk.get("item")
                        if isinstance(item, dict) and item.get("type") == "function_call":
                            item_id = str(item.get("id") or "")
                            call_id = str(item.get("call_id") or item_id or f"call_{len(tool_order)}")
                            name = str(item.get("name") or "tool").strip()
                            if item_id:
                                item_to_call_id[item_id] = call_id
                            raw_args = item.get("arguments") or ""
                            if isinstance(raw_args, str) and raw_args:
                                arg_buffers[call_id] = raw_args
                            args_preview = _format_tool_args(raw_args)
                            if call_id not in tool_map:
                                tool_map[call_id] = {
                                    "id": call_id,
                                    "name": name,
                                    "summary": args_preview,
                                    "raw": "",
                                    "started_at": time.perf_counter(),
                                    "duration_s": None,
                                }
                                tool_order.append(call_id)
                            yield {"type": "tool_start", "id": call_id, "name": name, "args": args_preview}
                        continue

                    if ev_type in ("response.function_call_arguments.delta", "response.function_call_arguments.done"):
                        item_id = str(chunk.get("item_id") or "")
                        call_id = str(chunk.get("call_id") or item_to_call_id.get(item_id) or item_id)
                        if call_id and call_id in tool_map:
                            if ev_type.endswith(".done") and chunk.get("arguments") is not None:
                                arg_buffers[call_id] = str(chunk.get("arguments"))
                            elif chunk.get("delta"):
                                arg_buffers[call_id] = arg_buffers.get(call_id, "") + str(chunk.get("delta"))
                            preview = _format_tool_args(arg_buffers.get(call_id, ""))
                            if preview != tool_map[call_id]["summary"]:
                                tool_map[call_id]["summary"] = preview
                                yield {
                                    "type": "tool_update",
                                    "id": call_id,
                                    "name": tool_map[call_id]["name"],
                                    "args": preview,
                                }
                        continue

                    if ev_type == "response.output_item.done":
                        item = chunk.get("item")
                        if not isinstance(item, dict):
                            continue
                        itype = item.get("type")
                        if itype == "function_call":
                            item_id = str(item.get("id") or "")
                            call_id = str(item.get("call_id") or item_to_call_id.get(item_id) or item_id)
                            name = str(item.get("name") or (tool_map.get(call_id, {}).get("name")) or "tool").strip()
                            if item_id and call_id:
                                item_to_call_id[item_id] = call_id
                            raw_args = item.get("arguments")
                            if raw_args is not None and raw_args != "":
                                arg_buffers[call_id] = str(raw_args) if not isinstance(raw_args, dict) else json.dumps(raw_args)
                            preview = _format_tool_args(arg_buffers.get(call_id, ""))
                            if call_id not in tool_map:
                                tool_map[call_id] = {
                                    "id": call_id,
                                    "name": name,
                                    "summary": preview,
                                    "raw": "",
                                    "started_at": time.perf_counter(),
                                    "duration_s": None,
                                }
                                tool_order.append(call_id)
                            else:
                                tool_map[call_id]["summary"] = preview
                            yield {"type": "tool_update", "id": call_id, "name": name, "args": preview}
                        elif itype == "function_call_output":
                            call_id = str(item.get("call_id") or item_to_call_id.get(str(item.get("id") or "")) or "")
                            if call_id and call_id in tool_map:
                                entry = tool_map[call_id]
                                dur = round(max(0.0, time.perf_counter() - float(entry["started_at"])), 1)
                                entry["duration_s"] = dur
                                out_val = item.get("output")
                                if out_val is not None:
                                    entry["raw"] = (str(out_val) if not isinstance(out_val, dict) else json.dumps(out_val))[:4000]
                                yield {
                                    "type": "tool_done",
                                    "id": call_id,
                                    "name": entry["name"],
                                    "args": entry["summary"],
                                    "duration_s": dur,
                                }
                        continue

                    if ev_type in (
                        "response.reasoning_summary_text.delta",
                        "response.reasoning_text.delta",
                        "response.reasoning.delta",
                    ):
                        delta = chunk.get("delta")
                        if delta:
                            s = str(delta)
                            thinking_parts.append(s)
                            yield {"type": "thinking", "content": s}
                        continue

                    if ev_type == "response.output_text.delta":
                        delta = chunk.get("delta")
                        if delta:
                            s = str(delta)
                            content_parts.append(s)
                            yield {"type": "delta", "content": s}
                        continue

                    if ev_type == "response.completed":
                        resp_obj = chunk.get("response")
                        if isinstance(resp_obj, dict):
                            if resp_obj.get("id"):
                                response_id = str(resp_obj["id"])
                            if resp_obj.get("model"):
                                actual_model = str(resp_obj["model"])
                            if isinstance(resp_obj.get("usage"), dict):
                                usage = resp_obj["usage"]
                        continue

    if fallback_needed:
        async for ev in chat_completion_stream(
            messages=fallback_messages or [],
            model=model,
            session_id=session_id,
            timeout=timeout,
        ):
            yield ev
        return

    tool_logs: list[dict[str, Any]] = []
    for cid in tool_order:
        entry = tool_map[cid]
        item_out: dict[str, Any] = {
            "name": entry["name"],
            "summary": entry["summary"],
            "raw": entry["raw"],
        }
        if entry["duration_s"] is not None:
            item_out["duration_s"] = entry["duration_s"]
        tool_logs.append(item_out)

    prompt_toks = int(usage.get("input_tokens") or usage.get("prompt_tokens") or 0)
    details = usage.get("input_tokens_details") or usage.get("prompt_tokens_details")
    cached_toks = int(details.get("cached_tokens") or 0) if isinstance(details, dict) else 0
    comp_toks = int(usage.get("output_tokens") or usage.get("completion_tokens") or 0)
    cost_usd = float(usage.get("cost") or 0.0)
    cached_pct = int((cached_toks / prompt_toks) * 100) if prompt_toks > 0 else 0

    yield {
        "type": "done",
        "response_id": response_id,
        "generation_id": response_id,
        "model": actual_model,
        "content": "".join(content_parts),
        "thinking": "".join(thinking_parts),
        "tool_logs": tool_logs,
        "prompt_tokens": prompt_toks,
        "cached_tokens": cached_toks,
        "completion_tokens": comp_toks,
        "cached_pct": cached_pct,
        "cost_usd": cost_usd,
    }
