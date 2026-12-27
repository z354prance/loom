"""Minimal health-check client for the 24GB M4 Mac Mini (Ollama / MLX)."""

import time
from typing import Any

import httpx

from ..config import DEFAULT_LOCAL_MODEL, DEFAULT_OLLAMA_URL
from ..db import get_all_settings


def _base_url(settings: dict) -> str:
    return (settings.get("local_url") or DEFAULT_OLLAMA_URL).rstrip("/")


async def check_health() -> dict[str, Any]:
    """Ping the M4 Mac Mini /models endpoint and measure latency."""
    settings = get_all_settings()
    url = f"{_base_url(settings)}/models"
    start = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=3.0) as client:
            resp = await client.get(url)
            resp.raise_for_status()
            ms = int((time.perf_counter() - start) * 1000)
            data = resp.json()
            models = [m.get("id") for m in data.get("data", []) if m.get("id")]
            return {
                "online": True,
                "latency_ms": ms,
                "model": settings.get("local_model", DEFAULT_LOCAL_MODEL),
                "available_models": models[:12],
            }
    except Exception as exc:
        return {
            "online": False,
            "latency_ms": None,
            "model": settings.get("local_model", DEFAULT_LOCAL_MODEL),
            "error": str(exc),
        }
