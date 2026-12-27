"""Thin OpenAI-compatible SSE client for Hermes Agent (:8642/v1)."""

import json
import time
from collections.abc import AsyncIterator
from typing import Any

import httpx

from ..config import DEFAULT_HERMES_URL
from ..db import get_all_settings


def _base_url(settings: dict[str, Any]) -> str:
    return (settings.get("hermes_url") or DEFAULT_HERMES_URL).rstrip("/")


def _headers(api_key: str, session_id: str | None = None) -> dict[str, str]:
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    if session_id:
        headers["X-Session-Id"] = f"loom-{session_id}"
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
            return {
                "online": True,
                "latency_ms": ms,
                "models": models[:50],
                "default_model": default_model or (models[0] if models else "hermes-agent"),
            }
    except Exception as exc:
        return {
            "online": False,
            "latency_ms": None,
            "models": [],
            "default_model": default_model or "hermes-agent",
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


async def responses_stream(
    input_content: Any,
    fallback_messages: list[dict[str, Any]] | None = None,
    model: str = "",
    previous_response_id: str = "",
    session_id: str = "",
    timeout: float = 180.0,
) -> AsyncIterator[dict[str, Any]]:
    """Stream live tool calls, reasoning, and text from Hermes stateful /v1/responses API."""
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
