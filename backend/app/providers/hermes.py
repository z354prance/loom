"""Thin OpenAI-compatible SSE client for Hermes Agent (:8642/v1)."""

import json
import time
from collections.abc import AsyncIterator
from typing import Any

import httpx

from ..db import get_all_settings


def _base_url(settings: dict[str, Any]) -> str:
    return (settings.get("hermes_url") or "http://10.0.0.90:8642/v1").rstrip("/")


def _headers(api_key: str, session_id: str | None = None) -> dict[str, str]:
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    if session_id:
        headers["X-Session-Id"] = f"loom-{session_id}"
    return headers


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
    """Stream tokens and optional reasoning deltas from Hermes /v1/chat/completions."""
    settings = get_all_settings()
    base = _base_url(settings)
    api_key = str(settings.get("hermes_api_key") or "").strip()
    configured_default = str(settings.get("hermes_default_model") or "").strip()

    content_parts: list[str] = []
    thinking_parts: list[str] = []
    tool_names: list[str] = []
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
                                tool_names.append(clean_name)
                                yield {"type": "tool", "name": clean_name}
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
        "generation_id": gen_id,
        "model": actual_model,
        "content": "".join(content_parts),
        "thinking": "".join(thinking_parts),
        "tools": tool_names,
        "prompt_tokens": prompt_toks,
        "cached_tokens": cached_toks,
        "completion_tokens": comp_toks,
        "cached_pct": cached_pct,
        "cost_usd": cost_usd,
    }
