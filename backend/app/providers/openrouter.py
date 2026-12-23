"""OpenRouter API client: live credits balance and model pricing catalog sync."""

from datetime import datetime, timezone
from typing import Any

import httpx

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
                "remaining_usd": round(remaining, 6),
                "total_credits": round(total_credits, 6),
                "total_usage": round(total_usage, 6),
            }
    except Exception as exc:
        return {"configured": True, "remaining_usd": None, "error": str(exc)}


async def fetch_key_usage() -> dict[str, Any]:
    """Query OpenRouter /api/v1/key for live per-key usage and daily spend."""
    settings = get_all_settings()
    api_key = settings.get("openrouter_api_key", "").strip()
    if not api_key:
        return {"configured": False, "usage": None, "usage_daily": None}
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(f"{OPENROUTER_BASE}/key", headers=_headers(api_key))
            if resp.status_code == 404:
                resp = await client.get(f"{OPENROUTER_BASE}/auth/key", headers=_headers(api_key))
            resp.raise_for_status()
            data = resp.json().get("data", {})
            return {
                "configured": True,
                "usage": round(float(data.get("usage") or 0.0), 6),
                "usage_daily": round(float(data.get("usage_daily") or 0.0), 6),
                "usage_weekly": round(float(data.get("usage_weekly") or 0.0), 6),
                "usage_monthly": round(float(data.get("usage_monthly") or 0.0), 6),
            }
    except Exception as exc:
        return {"configured": True, "usage": None, "usage_daily": None, "error": str(exc)}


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
