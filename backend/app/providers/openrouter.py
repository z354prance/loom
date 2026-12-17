"""OpenRouter API client: credits, model catalog sync, chat with failover, and image generation."""

import base64
import uuid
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


async def sync_model_catalog() -> dict[str, Any]:
    """Fetch OpenRouter /api/v1/models and store pricing/capabilities in SQLite."""
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.get(f"{OPENROUTER_BASE}/models")
        resp.raise_for_status()
        models = resp.json().get("data", [])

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


async def generate_image(prompt: str, model: str | None = None) -> dict[str, Any]:
    """Generate an image via OpenRouter and save it into /data/media/."""
    settings = get_all_settings()
    api_key = settings.get("openrouter_api_key", "").strip()
    if not api_key:
        raise RuntimeError("OpenRouter API key is not configured.")

    tiers = settings.get("tiers", {})
    img_tier = tiers.get("image", {})
    chosen_model = model or img_tier.get("primary") or "google/gemini-2.5-flash-image-preview"

    payload = {
        "model": chosen_model,
        "messages": [{"role": "user", "content": prompt}],
        "modalities": ["image", "text"],
        "usage": {"include": True},
    }
    async with httpx.AsyncClient(timeout=90.0) as client:
        resp = await client.post(
            f"{OPENROUTER_BASE}/chat/completions",
            headers=_headers(api_key),
            json=payload,
        )
        resp.raise_for_status()
        data = resp.json()

    message = data["choices"][0]["message"]
    images = message.get("images") or []
    usage = data.get("usage") or {}
    cost = float(usage.get("cost") or 0.0)

    saved_files: list[str] = []
    for idx, img in enumerate(images):
        url_val = (img.get("image_url") or {}).get("url") or ""
        if url_val.startswith("data:image/"):
            header, b64_data = url_val.split(",", 1)
            ext = "png" if "png" in header else "jpg"
            fname = f"loom-{uuid.uuid4().hex[:10]}-{idx}.{ext}"
            (MEDIA_DIR / fname).write_bytes(base64.b64decode(b64_data))
            saved_files.append(fname)

    return {
        "model": data.get("model") or chosen_model,
        "text": message.get("content") or "",
        "files": saved_files,
        "cost_usd": cost,
        "generation_id": data.get("id", ""),
    }
