"""System status, OpenRouter credits, M4 Mini health, settings, and catalog sync routes."""

from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from .. import auth
from ..db import get_all_settings, get_db, set_setting
from ..providers import local_m4, openrouter

router = APIRouter(prefix="/api", tags=["system"])


class SettingsPatch(BaseModel):
    openrouter_api_key: str | None = None
    local_url: str | None = None
    local_model: str | None = None
    embed_model: str | None = None
    github_token: str | None = None
    bias: int | None = None
    soft_task_cap_usd: float | None = None
    tiers: dict[str, Any] | None = None
    smart_nudge_dismissed: bool | None = None


@router.get("/status")
async def system_status(user: dict = Depends(auth.get_current_user)):
    credits = await openrouter.fetch_credits()
    m4 = await local_m4.check_health()

    today_prefix = datetime.now(timezone.utc).date().isoformat()
    with get_db() as conn:
        today_row = conn.execute(
            "SELECT COALESCE(SUM(cost_usd), 0.0) AS spend FROM cost_ledger WHERE user_id = ? AND created_at LIKE ?",
            (user["id"], f"{today_prefix}%"),
        ).fetchone()
        mem_row = conn.execute(
            "SELECT COUNT(*) AS cnt FROM memories WHERE user_id = ?", (user["id"],)
        ).fetchone()

    return {
        "credits": credits,
        "today_spend_usd": round(float(today_row["spend"] if today_row else 0.0), 4),
        "m4_mini": m4,
        "memory_count": int(mem_row["cnt"] if mem_row else 0),
    }


@router.get("/settings")
def read_settings(user: dict = Depends(auth.get_current_user)):
    s = get_all_settings()
    key = s.get("openrouter_api_key", "")
    gh = s.get("github_token", "")
    return {
        **s,
        "openrouter_api_key_masked": f"{key[:10]}••••{key[-4:]}" if len(key) > 14 else ("configured" if key else ""),
        "github_token_masked": "configured" if gh else "",
        "openrouter_api_key": "",
        "github_token": "",
    }


@router.put("/settings")
def write_settings(patch: SettingsPatch, user: dict = Depends(auth.get_current_user)):
    data = patch.model_dump(exclude_none=True)
    for k, v in data.items():
        if k in ("openrouter_api_key", "github_token") and v == "":
            continue
        set_setting(k, v)
    return {"ok": True}


@router.post("/catalog/sync")
async def sync_catalog(user: dict = Depends(auth.get_current_user)):
    return await openrouter.sync_model_catalog()
