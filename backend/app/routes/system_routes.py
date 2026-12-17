"""System status, OpenRouter credits, M4 Mini health, settings, and catalog sync routes."""

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .. import auth
from ..config import BACKUPS_DIR
from ..db import get_all_settings, get_db, set_setting
from ..providers import local_m4, openrouter
from ..services import mcp_client, memory, scheduler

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
    image_director_enabled: bool | None = None
    webhook_url: str | None = None
    smart_nudge_dismissed: bool | None = None


class McpServerCreate(BaseModel):
    name: str
    url: str
    api_key: str = ""


class McpServerPatch(BaseModel):
    enabled: bool | None = None


class SnippetPayload(BaseModel):
    command: str
    label: str
    prompt: str


class AutomationCreate(BaseModel):
    name: str
    prompt: str
    mode: str = "auto"
    interval_hours: int = 24


class AutomationPatch(BaseModel):
    enabled: bool | None = None


class BackupImportPayload(BaseModel):
    user_profile: str | None = None
    memories: list[dict[str, Any]] | None = None
    snippets: list[dict[str, Any]] | None = None
    automations: list[dict[str, Any]] | None = None
    settings: dict[str, Any] | None = None


class AgentProfilePayload(BaseModel):
    id: str = ""
    name: str
    description: str = ""
    mode: str = "auto"
    tool_group: str = "all"
    system_prompt: str = ""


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


@router.get("/catalog/recommendations")
def catalog_recommendations(user: dict = Depends(auth.get_current_user)):
    """Compare configured tier primaries against synced OpenRouter catalog pricing."""
    tiers = get_all_settings().get("tiers", {})
    with get_db() as conn:
        rows = conn.execute(
            "SELECT id, name, prompt_price, completion_price FROM model_catalog"
        ).fetchall()
    if not rows:
        return {"recommendations": []}

    price_map = {r["id"]: float(r["prompt_price"] or 0.0) for r in rows}
    recs = []
    for key in ("fast", "frontier", "reasoning", "image"):
        tier = tiers.get(key)
        if not tier:
            continue
        primary = tier.get("primary", "")
        fallbacks = tier.get("fallbacks", [])
        label = tier.get("label", key)

        if primary not in price_map:
            fb = next((f for f in fallbacks if f in price_map), None)
            if fb:
                recs.append({
                    "tier": key,
                    "label": label,
                    "current": primary,
                    "suggested": fb,
                    "reason": "Current primary not found in synced OpenRouter catalog",
                })
        elif price_map[primary] > 0:
            cheaper = [
                f for f in fallbacks
                if f in price_map and 0 < price_map[f] <= price_map[primary] * 0.70
            ]
            if cheaper:
                best_fb = min(cheaper, key=lambda f: price_map[f])
                pct = int((1 - price_map[best_fb] / price_map[primary]) * 100)
                recs.append({
                    "tier": key,
                    "label": label,
                    "current": primary,
                    "suggested": best_fb,
                    "reason": f"{pct}% lower prompt cost in synced catalog",
                })
    return {"recommendations": recs}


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


def _sanitize_mcp(srv: dict[str, Any]) -> dict[str, Any]:
    tools = srv.get("tools") or []
    return {
        "id": srv.get("id", ""),
        "name": srv.get("name", ""),
        "url": srv.get("url", ""),
        "api_key_masked": "configured" if srv.get("api_key") else "",
        "enabled": bool(srv.get("enabled", True)),
        "tool_count": len(tools),
        "tools": [t.get("name", "") for t in tools if t.get("name")],
        "last_error": srv.get("last_error"),
    }


@router.get("/mcp/servers")
def list_mcp_servers(user: dict = Depends(auth.get_current_user)):
    servers = get_all_settings().get("mcp_servers") or []
    return [_sanitize_mcp(s) for s in servers]


@router.post("/mcp/servers")
async def add_mcp_server(payload: McpServerCreate, user: dict = Depends(auth.get_current_user)):
    if not payload.name.strip() or not payload.url.strip():
        raise HTTPException(status_code=400, detail="Server name and URL are required")
    server = {
        "id": str(uuid.uuid4())[:8],
        "name": payload.name.strip(),
        "url": payload.url.strip(),
        "api_key": payload.api_key.strip(),
        "enabled": True,
        "tools": [],
        "last_error": None,
    }
    tools, err = await mcp_client.sync_server_tools(server)
    server["tools"] = tools
    server["last_error"] = err

    servers = list(get_all_settings().get("mcp_servers") or [])
    servers.append(server)
    set_setting("mcp_servers", servers)
    return _sanitize_mcp(server)


@router.post("/mcp/servers/{server_id}/sync")
async def sync_mcp_server(server_id: str, user: dict = Depends(auth.get_current_user)):
    servers = list(get_all_settings().get("mcp_servers") or [])
    for srv in servers:
        if srv.get("id") == server_id:
            tools, err = await mcp_client.sync_server_tools(srv)
            srv["tools"] = tools
            srv["last_error"] = err
            set_setting("mcp_servers", servers)
            return _sanitize_mcp(srv)
    raise HTTPException(status_code=404, detail="MCP server not found")


@router.patch("/mcp/servers/{server_id}")
def patch_mcp_server(server_id: str, payload: McpServerPatch, user: dict = Depends(auth.get_current_user)):
    servers = list(get_all_settings().get("mcp_servers") or [])
    for srv in servers:
        if srv.get("id") == server_id:
            if payload.enabled is not None:
                srv["enabled"] = payload.enabled
            set_setting("mcp_servers", servers)
            return _sanitize_mcp(srv)
    raise HTTPException(status_code=404, detail="MCP server not found")


@router.delete("/mcp/servers/{server_id}")
def delete_mcp_server(server_id: str, user: dict = Depends(auth.get_current_user)):
    servers = list(get_all_settings().get("mcp_servers") or [])
    updated = [s for s in servers if s.get("id") != server_id]
    if len(updated) == len(servers):
        raise HTTPException(status_code=404, detail="MCP server not found")
    set_setting("mcp_servers", updated)
    return {"ok": True}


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


@router.get("/automations")
def list_automations(user: dict = Depends(auth.get_current_user)):
    return get_all_settings().get("automations") or []


@router.post("/automations")
def create_automation(payload: AutomationCreate, user: dict = Depends(auth.get_current_user)):
    if not payload.name.strip() or not payload.prompt.strip():
        raise HTTPException(status_code=400, detail="Name and prompt are required")
    item = {
        "id": str(uuid.uuid4())[:8],
        "user_id": user["id"],
        "name": payload.name.strip(),
        "prompt": payload.prompt.strip(),
        "mode": payload.mode,
        "interval_hours": max(1, min(int(payload.interval_hours), 720)),
        "enabled": True,
        "last_run_at": None,
        "last_task_id": None,
    }
    automations = list(get_all_settings().get("automations") or [])
    automations.append(item)
    set_setting("automations", automations)
    return item


@router.patch("/automations/{auto_id}")
def patch_automation(auto_id: str, payload: AutomationPatch, user: dict = Depends(auth.get_current_user)):
    automations = list(get_all_settings().get("automations") or [])
    for a in automations:
        if a.get("id") == auto_id:
            if payload.enabled is not None:
                a["enabled"] = payload.enabled
            set_setting("automations", automations)
            return a
    raise HTTPException(status_code=404, detail="Automation not found")


@router.post("/automations/{auto_id}/run")
async def run_automation_now(auto_id: str, user: dict = Depends(auth.get_current_user)):
    automations = list(get_all_settings().get("automations") or [])
    for a in automations:
        if a.get("id") == auto_id:
            task_id = await scheduler.run_automation(a)
            return {"ok": True, "task_id": task_id}
    raise HTTPException(status_code=404, detail="Automation not found")


@router.delete("/automations/{auto_id}")
def delete_automation(auto_id: str, user: dict = Depends(auth.get_current_user)):
    automations = list(get_all_settings().get("automations") or [])
    updated = [a for a in automations if a.get("id") != auto_id]
    if len(updated) == len(automations):
        raise HTTPException(status_code=404, detail="Automation not found")
    set_setting("automations", updated)
    return {"ok": True}


@router.get("/backup/export")
def export_backup(user: dict = Depends(auth.get_current_user)):
    settings = get_all_settings()
    with get_db() as conn:
        mems = conn.execute(
            "SELECT category, content, project_id, confidence, created_at FROM memories WHERE user_id = ?",
            (user["id"],),
        ).fetchall()
    backups = sorted(p.name for p in BACKUPS_DIR.glob("loom-*.db")) if BACKUPS_DIR.exists() else []
    return {
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "user_profile": user.get("user_profile", ""),
        "memories": [dict(m) for m in mems],
        "snippets": settings.get("snippets") or [],
        "automations": settings.get("automations") or [],
        "settings": {
            "bias": settings.get("bias", 3),
            "soft_task_cap_usd": settings.get("soft_task_cap_usd", 0.5),
            "image_director_enabled": settings.get("image_director_enabled", True),
            "tiers": settings.get("tiers", {}),
        },
        "sqlite_backups": backups,
    }


@router.post("/backup/import")
async def import_backup(payload: BackupImportPayload, user: dict = Depends(auth.get_current_user)):
    if payload.user_profile is not None:
        with get_db() as conn:
            conn.execute("UPDATE users SET user_profile = ? WHERE id = ?", (payload.user_profile, user["id"]))
    imported_memories = 0
    if payload.memories:
        with get_db() as conn:
            existing = {
                r["content"]
                for r in conn.execute("SELECT content FROM memories WHERE user_id = ?", (user["id"],)).fetchall()
            }
        for m in payload.memories:
            content = str(m.get("content", "")).strip()
            if content and content not in existing:
                await memory.save_memory(
                    user_id=user["id"],
                    category=str(m.get("category", "fact")),
                    content=content,
                    project_id=m.get("project_id"),
                )
                imported_memories += 1
    if payload.snippets is not None:
        set_setting("snippets", payload.snippets)
    if payload.automations is not None:
        set_setting("automations", payload.automations)
    if payload.settings:
        for k in ("bias", "soft_task_cap_usd", "image_director_enabled", "tiers"):
            if k in payload.settings:
                set_setting(k, payload.settings[k])
    return {"ok": True, "imported_memories": imported_memories}


@router.post("/webhook/test")
async def test_webhook(user: dict = Depends(auth.get_current_user)):
    ok, detail = await scheduler.send_webhook("Loom Test Notification", "Webhook notifications are connected!")
    if not ok:
        raise HTTPException(status_code=400, detail=detail)
    return {"ok": True, "detail": detail}


@router.get("/agents")
def list_agents(user: dict = Depends(auth.get_current_user)):
    return get_all_settings().get("agents") or []


@router.post("/agents")
def upsert_agent(payload: AgentProfilePayload, user: dict = Depends(auth.get_current_user)):
    if not payload.name.strip():
        raise HTTPException(status_code=400, detail="Agent name is required")
    aid = payload.id.strip() or "".join(c for c in payload.name.strip().lower() if c.isalnum() or c in "-_")[:24] or str(uuid.uuid4())[:8]
    item = {
        "id": aid,
        "name": payload.name.strip(),
        "description": payload.description.strip(),
        "mode": payload.mode or "auto",
        "tool_group": payload.tool_group or "all",
        "system_prompt": payload.system_prompt.strip(),
    }
    agents = [a for a in (get_all_settings().get("agents") or []) if a.get("id") != aid]
    agents.append(item)
    set_setting("agents", agents)
    return item


@router.delete("/agents/{agent_id}")
def delete_agent(agent_id: str, user: dict = Depends(auth.get_current_user)):
    if agent_id == "general":
        raise HTTPException(status_code=400, detail="Cannot delete default Generalist agent")
    agents = list(get_all_settings().get("agents") or [])
    updated = [a for a in agents if a.get("id") != agent_id]
    if len(updated) == len(agents):
        raise HTTPException(status_code=404, detail="Agent not found")
    set_setting("agents", updated)
    return {"ok": True}
