"""OpenRouter API client: credits, model catalog sync, chat with failover, and image generation."""

import base64
import json
import uuid
from collections.abc import AsyncIterator
from datetime import datetime, timezone
from typing import Any

import httpx

from ..config import MEDIA_DIR
from ..db import get_all_settings, get_db, set_setting

OPENROUTER_BASE = "https://openrouter.ai/api/v1"


def _headers(api_key: str) -> dict[str, str]:
    return {
        "Authorization": f"Bearer {api_key}",
        "HTTP-Referer": "https://loom.local",
        "X-Title": "Loom",
        "Content-Type": "application/json",
    }


async def fetch_credits() -> dict[str, Any]:
    """Query OpenRouter /api/v1/credits for live pre-paid balance."""
    settings = get_all_settings()
    api_key = settings.get("openrouter_api_key", "").strip()
    if not api_key:
        return {"configured": False, "remaining_usd": None, "total_credits": None, "total_usage": None}
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(f"{OPENROUTER_BASE}/credits", headers=_headers(api_key))
            resp.raise_for_status()
            data = resp.json().get("data", {})
            total_credits = float(data.get("total_credits", 0.0))
            total_usage = float(data.get("total_usage", 0.0))
            remaining = max(0.0, total_credits - total_usage)
            return {
                "configured": True,
                "remaining_usd": round(remaining, 4),
                "total_credits": round(total_credits, 4),
                "total_usage": round(total_usage, 4),
            }
    except Exception as exc:
        return {"configured": True, "remaining_usd": None, "error": str(exc)}


def _extract_error_message(resp: httpx.Response) -> str:
    try:
        err = resp.json().get("error") or {}
        if isinstance(err, dict) and err.get("message"):
            return str(err["message"])
    except Exception:
        pass
    return f"HTTP {resp.status_code}"


async def sync_model_catalog() -> dict[str, Any]:
    """Fetch OpenRouter /api/v1/models and store pricing/capabilities in SQLite."""
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.get(f"{OPENROUTER_BASE}/models")
        resp.raise_for_status()
        models = resp.json().get("data", [])
        try:
            img_resp = await client.get(f"{OPENROUTER_BASE}/models?output_modalities=image")
            if img_resp.status_code == 200:
                seen = {m.get("id") for m in models}
                for im in img_resp.json().get("data", []):
                    if im.get("id") and im["id"] not in seen:
                        models.append(im)
                        seen.add(im["id"])
        except Exception:
            pass

    with get_db() as conn:
        for m in models:
            mid = m.get("id")
            if not mid:
                continue
            pricing = m.get("pricing") or {}
            arch = m.get("architecture") or {}
            supp_params = m.get("supported_parameters") or []
            modality = str(arch.get("modality", ""))
            conn.execute(
                """
                INSERT INTO model_catalog (
                    id, name, context_length, prompt_price, completion_price,
                    supports_tools, supports_vision, supports_cache, raw_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    name=excluded.name,
                    context_length=excluded.context_length,
                    prompt_price=excluded.prompt_price,
                    completion_price=excluded.completion_price,
                    supports_tools=excluded.supports_tools,
                    supports_vision=excluded.supports_vision,
                    supports_cache=excluded.supports_cache
                """,
                (
                    mid,
                    m.get("name", mid),
                    int(m.get("context_length") or 0),
                    float(pricing.get("prompt") or 0.0),
                    float(pricing.get("completion") or 0.0),
                    1 if "tools" in supp_params else 0,
                    1 if "image" in modality else 0,
                    1 if "cache_control" in supp_params or "anthropic" in mid or "google" in mid or "openai" in mid else 0,
                    "{}",
                ),
            )
    now = datetime.now(timezone.utc).isoformat()
    set_setting("last_catalog_sync", now)
    return {"synced_count": len(models), "synced_at": now}


async def chat_completion_with_failover(
    models: list[str],
    messages: list[dict[str, Any]],
    tools: list[dict[str, Any]] | None = None,
    temperature: float = 0.3,
    max_tokens: int = 4096,
) -> dict[str, Any]:
    """Call OpenRouter with exact usage accounting and automatic tier failover."""
    settings = get_all_settings()
    api_key = settings.get("openrouter_api_key", "").strip()
    if not api_key:
        raise RuntimeError("OpenRouter API key is not configured. Add it in Settings.")

    last_error: Exception | None = None
    async with httpx.AsyncClient(timeout=90.0) as client:
        for model_id in models:
            payload: dict[str, Any] = {
                "model": model_id,
                "messages": messages,
                "temperature": temperature,
                "max_tokens": max_tokens,
                "usage": {"include": True},
            }
            if tools:
                payload["tools"] = tools
                payload["tool_choice"] = "auto"

            try:
                resp = await client.post(
                    f"{OPENROUTER_BASE}/chat/completions",
                    headers=_headers(api_key),
                    json=payload,
                )
                if resp.status_code in (429, 502, 503, 504):
                    last_error = RuntimeError(f"{model_id} returned HTTP {resp.status_code}")
                    continue
                resp.raise_for_status()
                data = resp.json()
                choice = data["choices"][0]["message"]
                usage = data.get("usage") or {}
                prompt_toks = int(usage.get("prompt_tokens") or 0)
                cached_toks = int((usage.get("prompt_tokens_details") or {}).get("cached_tokens") or 0)
                comp_toks = int(usage.get("completion_tokens") or 0)
                cost = float(usage.get("cost") or 0.0)
                cached_pct = int((cached_toks / prompt_toks) * 100) if prompt_toks > 0 else 0
                return {
                    "generation_id": data.get("id", ""),
                    "model": data.get("model") or model_id,
                    "content": choice.get("content") or "",
                    "tool_calls": choice.get("tool_calls") or [],
                    "prompt_tokens": prompt_toks,
                    "cached_tokens": cached_toks,
                    "completion_tokens": comp_toks,
                    "cached_pct": cached_pct,
                    "cost_usd": cost,
                }
            except Exception as exc:
                last_error = exc
                continue

    raise RuntimeError(f"All models in tier failed: {last_error}")


async def chat_completion_stream_with_failover(
    models: list[str],
    messages: list[dict[str, Any]],
    tools: list[dict[str, Any]] | None = None,
    temperature: float = 0.3,
    max_tokens: int = 4096,
) -> AsyncIterator[dict[str, Any]]:
    """Stream OpenRouter tokens with automatic tier failover before first token."""
    settings = get_all_settings()
    api_key = settings.get("openrouter_api_key", "").strip()
    if not api_key:
        raise RuntimeError("OpenRouter API key is not configured. Add it in Settings.")

    last_error: Exception | None = None
    async with httpx.AsyncClient(timeout=120.0) as client:
        for model_id in models:
            payload: dict[str, Any] = {
                "model": model_id,
                "messages": messages,
                "temperature": temperature,
                "max_tokens": max_tokens,
                "stream": True,
                "usage": {"include": True},
            }
            if tools:
                payload["tools"] = tools
                payload["tool_choice"] = "auto"

            emitted_any = False
            content_parts: list[str] = []
            tool_calls_map: dict[int, dict[str, Any]] = {}
            usage: dict[str, Any] = {}
            gen_id = ""
            actual_model = model_id

            try:
                async with client.stream(
                    "POST",
                    f"{OPENROUTER_BASE}/chat/completions",
                    headers=_headers(api_key),
                    json=payload,
                ) as resp:
                    if resp.status_code in (429, 502, 503, 504):
                        last_error = RuntimeError(f"{model_id} returned HTTP {resp.status_code}")
                        continue
                    resp.raise_for_status()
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
                        if chunk.get("id"):
                            gen_id = chunk["id"]
                        if chunk.get("model"):
                            actual_model = chunk["model"]
                        if chunk.get("usage"):
                            usage = chunk["usage"]
                        choices = chunk.get("choices") or []
                        if not choices:
                            continue
                        delta = choices[0].get("delta") or {}
                        text_delta = delta.get("content")
                        if text_delta:
                            emitted_any = True
                            content_parts.append(text_delta)
                            yield {"type": "delta", "content": text_delta}
                        for tc in delta.get("tool_calls") or []:
                            emitted_any = True
                            idx = int(tc.get("index", 0))
                            entry = tool_calls_map.setdefault(
                                idx,
                                {"id": tc.get("id") or f"call_{idx}", "type": "function", "function": {"name": "", "arguments": ""}},
                            )
                            if tc.get("id"):
                                entry["id"] = tc["id"]
                            fn = tc.get("function") or {}
                            if fn.get("name"):
                                entry["function"]["name"] += fn["name"]
                            if fn.get("arguments"):
                                entry["function"]["arguments"] += fn["arguments"]

                prompt_toks = int(usage.get("prompt_tokens") or 0)
                cached_toks = int((usage.get("prompt_tokens_details") or {}).get("cached_tokens") or 0)
                comp_toks = int(usage.get("completion_tokens") or 0)
                cost = float(usage.get("cost") or 0.0)
                cached_pct = int((cached_toks / prompt_toks) * 100) if prompt_toks > 0 else 0
                ordered_tools = [tool_calls_map[k] for k in sorted(tool_calls_map.keys())]
                yield {
                    "type": "done",
                    "generation_id": gen_id,
                    "model": actual_model,
                    "content": "".join(content_parts),
                    "tool_calls": ordered_tools,
                    "prompt_tokens": prompt_toks,
                    "cached_tokens": cached_toks,
                    "completion_tokens": comp_toks,
                    "cached_pct": cached_pct,
                    "cost_usd": cost,
                }
                return
            except Exception as exc:
                last_error = exc
                if emitted_any:
                    raise
                continue

    raise RuntimeError(f"All models in tier failed: {last_error}")


async def _fetch_live_image_models(client: httpx.AsyncClient) -> list[str]:
    """Discover currently active image-output models from OpenRouter."""
    try:
        resp = await client.get(f"{OPENROUTER_BASE}/models?output_modalities=image")
        if resp.status_code != 200:
            return []
        ids = [m["id"] for m in resp.json().get("data", []) if m.get("id")]
        preferred_prefixes = ("google/gemini", "openai/gpt", "black-forest-labs/flux")
        ordered = [i for i in ids if i.startswith(preferred_prefixes)] + [
            i for i in ids if not i.startswith(preferred_prefixes)
        ]
        return ordered[:5]
    except Exception:
        return []


async def generate_image(
    prompt: str,
    model: str | None = None,
    aspect_ratio: str | None = None,
) -> dict[str, Any]:
    """Generate an image via OpenRouter with model failover and save it into /data/media/."""
    settings = get_all_settings()
    api_key = settings.get("openrouter_api_key", "").strip()
    if not api_key:
        raise RuntimeError("OpenRouter API key is not configured.")

    tiers = settings.get("tiers", {})
    img_tier = tiers.get("image", {})
    raw_candidates = [
        model or "",
        img_tier.get("primary") or "",
        *(img_tier.get("fallbacks") or []),
        "google/gemini-2.5-flash-image",
        "openai/gpt-5-image-mini",
        "black-forest-labs/flux.2-pro",
    ]
    candidates: list[str] = []
    for c in raw_candidates:
        c_clean = str(c).strip()
        if c_clean and c_clean not in candidates:
            candidates.append(c_clean)

    attempted: set[str] = set()
    last_error = "No image models available"

    async with httpx.AsyncClient(timeout=90.0) as client:
        idx = 0
        discovered = False
        while idx < len(candidates):
            chosen_model = candidates[idx]
            idx += 1
            if chosen_model in attempted:
                continue
            attempted.add(chosen_model)

            resp: httpx.Response | None = None
            attempts: list[tuple[list[str], bool]] = [
                (["image", "text"], bool(aspect_ratio and aspect_ratio in {"1:1", "16:9", "9:16", "4:3", "3:4"})),
                (["image"], bool(aspect_ratio and aspect_ratio in {"1:1", "16:9", "9:16", "4:3", "3:4"})),
            ]
            if aspect_ratio:
                attempts.append((["image", "text"], False))
                attempts.append((["image"], False))

            for modalities, use_ratio in attempts:
                payload: dict[str, Any] = {
                    "model": chosen_model,
                    "messages": [{"role": "user", "content": prompt}],
                    "modalities": modalities,
                    "usage": {"include": True},
                }
                if use_ratio and aspect_ratio:
                    payload["image_config"] = {"aspect_ratio": aspect_ratio}
                resp = await client.post(
                    f"{OPENROUTER_BASE}/chat/completions",
                    headers=_headers(api_key),
                    json=payload,
                )
                if resp.status_code not in (400, 404):
                    break

            if resp is None or resp.status_code >= 400:
                last_error = f"{chosen_model}: {_extract_error_message(resp) if resp is not None else 'no response'}"
                if idx >= len(candidates) and not discovered:
                    discovered = True
                    for live_id in await _fetch_live_image_models(client):
                        if live_id not in attempted and live_id not in candidates:
                            candidates.append(live_id)
                continue

            data = resp.json()
            message = (data.get("choices") or [{}])[0].get("message") or {}
            images = list(message.get("images") or [])
            content_val = message.get("content")
            text_parts: list[str] = []
            if isinstance(content_val, str):
                text_parts.append(content_val)
            elif isinstance(content_val, list):
                for part in content_val:
                    if isinstance(part, dict):
                        if part.get("type") == "text" and part.get("text"):
                            text_parts.append(str(part["text"]))
                        elif part.get("type") == "image_url":
                            images.append(part)

            usage = data.get("usage") or {}
            cost = float(usage.get("cost") or 0.0)
            saved_files: list[str] = []

            for img_idx, img in enumerate(images):
                url_val = (img.get("image_url") or {}).get("url") or img.get("url") or ""
                if url_val.startswith("data:image/"):
                    header, b64_data = url_val.split(",", 1)
                    ext = "png" if "png" in header else ("webp" if "webp" in header else "jpg")
                    fname = f"loom-{uuid.uuid4().hex[:10]}-{img_idx}.{ext}"
                    (MEDIA_DIR / fname).write_bytes(base64.b64decode(b64_data))
                    saved_files.append(fname)
                elif url_val.startswith("http"):
                    try:
                        img_dl = await client.get(url_val)
                        if img_dl.status_code == 200 and img_dl.content:
                            ctype = img_dl.headers.get("content-type", "")
                            ext = "png" if "png" in ctype else ("webp" if "webp" in ctype else "jpg")
                            fname = f"loom-{uuid.uuid4().hex[:10]}-{img_idx}.{ext}"
                            (MEDIA_DIR / fname).write_bytes(img_dl.content)
                            saved_files.append(fname)
                    except Exception:
                        pass

            if not saved_files:
                last_error = f"{chosen_model} returned no image data"
                if idx >= len(candidates) and not discovered:
                    discovered = True
                    for live_id in await _fetch_live_image_models(client):
                        if live_id not in attempted and live_id not in candidates:
                            candidates.append(live_id)
                continue

            return {
                "model": data.get("model") or chosen_model,
                "text": "\n".join(text_parts).strip(),
                "files": saved_files,
                "cost_usd": cost,
                "generation_id": data.get("id", ""),
            }

    raise RuntimeError(f"Image generation failed: {last_error}")
