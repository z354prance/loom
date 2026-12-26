"""System status, OpenRouter credits, Hermes/M4 health, settings, analytics, snippets, and backups."""

import asyncio
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .. import auth
from ..config import BACKUPS_DIR, DEFAULT_AUTO_COMPACT_TOKENS, DEFAULT_OBSIDIAN_VAULT_PATH
from ..db import get_all_settings, get_db, set_setting
from ..providers import hermes, local_m4, openrouter
from ..services import scheduler

router = APIRouter(prefix="/api", tags=["system"])


class SettingsPatch(BaseModel):
    openrouter_api_key: str | None = None
    hermes_url: str | None = None
    hermes_api_key: str | None = None
    hermes_default_model: str | None = None
    hindsight_url: str | None = None
    obsidian_url: str | None = None
    local_url: str | None = None
    local_model: str | None = None
    soft_task_cap_usd: float | None = None
    auto_compact_tokens: int | None = None
    obsidian_vault_path: str | None = None
    webhook_url: str | None = None


class SnippetPayload(BaseModel):
    command: str
    label: str
    prompt: str


class BackupImportPayload(BaseModel):
    snippets: list[dict[str, Any]] | None = None
    settings: dict[str, Any] | None = None


def _mask_key(val: str) -> str:
    if len(val) > 14:
        return f"{val[:8]}••••{val[-4:]}"
    return "configured" if val else ""


@router.get("/status")
async def system_status(user: dict = Depends(auth.get_current_user)):
    credits, key_usage, hermes_status, m4 = await asyncio.gather(
        openrouter.fetch_credits(),
        openrouter.fetch_key_usage(),
        hermes.check_health(),
        local_m4.check_health(),
    )

    today_prefix = datetime.now(timezone.utc).date().isoformat()
    with get_db() as conn:
        today_row = conn.execute(
            "SELECT COALESCE(SUM(cost_usd), 0.0) AS spend FROM cost_ledger WHERE user_id = ? AND created_at LIKE ?",
            (user["id"], f"{today_prefix}%"),
        ).fetchone()

    local_today_spend = float(today_row["spend"] if today_row else 0.0)
    or_daily = float(key_usage.get("usage_daily") or 0.0)
    today_spend_usd = round(max(local_today_spend, or_daily), 4)

    return {
        "credits": credits,
        "today_spend_usd": today_spend_usd,
        "hermes": hermes_status,
        "m4_mini": m4,
    }


@router.get("/settings")
def read_settings(user: dict = Depends(auth.get_current_user)):
    s = get_all_settings()
    or_key = str(s.get("openrouter_api_key") or "")
    h_key = str(s.get("hermes_api_key") or "")
    return {
        "openrouter_api_key_masked": _mask_key(or_key),
        "hermes_api_key_masked": _mask_key(h_key),
        "hermes_url": s.get("hermes_url", "http://10.0.0.90:8642/v1"),
        "hermes_default_model": s.get("hermes_default_model", ""),
        "hindsight_url": s.get("hindsight_url", "http://10.0.0.92:9999"),
        "obsidian_url": s.get("obsidian_url", "http://10.0.0.91:3000"),
        "local_url": s.get("local_url", "http://10.0.0.7:11434/v1"),
        "local_model": s.get("local_model", "qwen3.5:9b"),
        "soft_task_cap_usd": s.get("soft_task_cap_usd", 0.50),
        "auto_compact_tokens": s.get("auto_compact_tokens", DEFAULT_AUTO_COMPACT_TOKENS),
        "obsidian_vault_path": s.get("obsidian_vault_path", DEFAULT_OBSIDIAN_VAULT_PATH),
        "webhook_url": s.get("webhook_url", ""),
        "last_catalog_sync": s.get("last_catalog_sync"),
        "openrouter_api_key": "",
        "hermes_api_key": "",
    }


@router.put("/settings")
def write_settings(patch: SettingsPatch, user: dict = Depends(auth.get_current_user)):
    data = patch.model_dump(exclude_none=True)
    for k, v in data.items():
        if k in ("openrouter_api_key", "hermes_api_key") and v == "":
            continue
        set_setting(k, v)
    return {"ok": True}


@router.post("/catalog/sync")
async def sync_catalog(user: dict = Depends(auth.get_current_user)):
    return await openrouter.sync_model_catalog()


@router.get("/catalog")
def list_catalog(q: str = "", limit: int = 80, user: dict = Depends(auth.get_current_user)):
    """Search synced OpenRouter models from SQLite."""
    like = f"%{q.strip().lower()}%"
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT id, name, context_length, prompt_price, completion_price,
                   supports_tools, supports_vision, supports_cache
            FROM model_catalog
            WHERE lower(id) LIKE ? OR lower(name) LIKE ?
            ORDER BY prompt_price ASC
            LIMIT ?
            """,
            (like, like, max(1, min(limit, 200))),
        ).fetchall()
    return [dict(r) for r in rows]


@router.get("/analytics")
def spend_analytics(user: dict = Depends(auth.get_current_user)):
    """Return 7-day spend, cache hit savings, local free turns, and top tasks."""
    today = datetime.now(timezone.utc).date()
    days = [(today - timedelta(days=i)).isoformat() for i in range(6, -1, -1)]
    day_map = {
        d: {"date": d, "spend_usd": 0.0, "calls": 0, "cached_tokens": 0, "prompt_tokens": 0}
        for d in days
    }

    with get_db() as conn:
        ledger_rows = conn.execute(
            """
            SELECT substr(created_at, 1, 10) AS day, cost_usd, prompt_tokens, cached_tokens
            FROM cost_ledger
            WHERE user_id = ?
            """,
            (user["id"],),
        ).fetchall()

        total_spend = 0.0
        total_prompt = 0
        total_cached = 0
        for r in ledger_rows:
            c = float(r["cost_usd"] or 0.0)
            p = int(r["prompt_tokens"] or 0)
            ca = int(r["cached_tokens"] or 0)
            total_spend += c
            total_prompt += p
            total_cached += ca
            d = r["day"]
            if d in day_map:
                day_map[d]["spend_usd"] += c
                day_map[d]["calls"] += 1
                day_map[d]["cached_tokens"] += ca
                day_map[d]["prompt_tokens"] += p

        local_row = conn.execute(
            """
            SELECT COUNT(*) AS cnt
            FROM messages m
            JOIN tasks t ON t.id = m.task_id
            WHERE t.user_id = ? AND m.role = 'assistant' AND m.cost_usd = 0.0
            """,
            (user["id"],),
        ).fetchone()

        top_tasks = conn.execute(
            """
            SELECT id, title, total_cost_usd, route_label
            FROM tasks
            WHERE user_id = ?
            ORDER BY total_cost_usd DESC
            LIMIT 5
            """,
            (user["id"],),
        ).fetchall()

    avg_cache_pct = int((total_cached / total_prompt) * 100) if total_prompt > 0 else 0
    return {
        "last_7_days": [
            {**day_map[d], "spend_usd": round(day_map[d]["spend_usd"], 4)} for d in days
        ],
        "totals": {
            "total_spend_usd": round(total_spend, 4),
            "total_calls": len(ledger_rows),
            "local_free_turns": int(local_row["cnt"] if local_row else 0),
            "avg_cache_pct": avg_cache_pct,
            "total_cached_tokens": total_cached,
        },
        "top_tasks": [dict(t) for t in top_tasks],
    }


@router.get("/snippets")
def list_snippets(user: dict = Depends(auth.get_current_user)):
    return get_all_settings().get("snippets") or []


@router.post("/snippets")
def upsert_snippet(payload: SnippetPayload, user: dict = Depends(auth.get_current_user)):
    cmd = payload.command.strip().lstrip("/").lower()
    if not cmd or not payload.prompt.strip():
        raise HTTPException(status_code=400, detail="Command and prompt are required")
    snippets = [s for s in (get_all_settings().get("snippets") or []) if s.get("command") != cmd]
    item = {"command": cmd, "label": payload.label.strip() or cmd, "prompt": payload.prompt.strip()}
    snippets.append(item)
    set_setting("snippets", snippets)
    return item


@router.delete("/snippets/{command}")
def delete_snippet(command: str, user: dict = Depends(auth.get_current_user)):
    cmd = command.strip().lstrip("/").lower()
    snippets = list(get_all_settings().get("snippets") or [])
    updated = [s for s in snippets if s.get("command") != cmd]
    if len(updated) == len(snippets):
        raise HTTPException(status_code=404, detail="Snippet not found")
    set_setting("snippets", updated)
    return {"ok": True}


@router.get("/backup/export")
def export_backup(user: dict = Depends(auth.get_current_user)):
    settings = get_all_settings()
    backups = sorted(p.name for p in BACKUPS_DIR.glob("loom-*.db")) if BACKUPS_DIR.exists() else []
    return {
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "snippets": settings.get("snippets") or [],
        "settings": {
            "hermes_url": settings.get("hermes_url", "http://10.0.0.90:8642/v1"),
            "hermes_default_model": settings.get("hermes_default_model", ""),
            "hindsight_url": settings.get("hindsight_url", "http://10.0.0.92:9999"),
            "obsidian_url": settings.get("obsidian_url", "http://10.0.0.91:3000"),
            "local_url": settings.get("local_url", "http://10.0.0.7:11434/v1"),
            "local_model": settings.get("local_model", "qwen3.5:9b"),
            "soft_task_cap_usd": settings.get("soft_task_cap_usd", 0.5),
            "webhook_url": settings.get("webhook_url", ""),
        },
        "sqlite_backups": backups,
    }


@router.post("/backup/import")
def import_backup(payload: BackupImportPayload, user: dict = Depends(auth.get_current_user)):
    if payload.snippets is not None:
        set_setting("snippets", payload.snippets)
    if payload.settings:
        allowed = (
            "hermes_url",
            "hermes_default_model",
            "hindsight_url",
            "obsidian_url",
            "local_url",
            "local_model",
            "soft_task_cap_usd",
            "webhook_url",
        )
        for k in allowed:
            if k in payload.settings:
                set_setting(k, payload.settings[k])
    return {"ok": True}


@router.post("/webhook/test")
async def test_webhook(user: dict = Depends(auth.get_current_user)):
    ok, detail = await scheduler.send_webhook("Loom Test Notification", "Webhook notifications are connected!")
    if not ok:
        raise HTTPException(status_code=400, detail=detail)
    return {"ok": True, "detail": detail}
