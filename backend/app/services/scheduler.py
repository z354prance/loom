"""Background scheduler for nightly SQLite backups and recurring user automations."""

import asyncio
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx

from ..config import BACKUPS_DIR, DB_PATH, WORKSPACES_DIR
from ..db import get_all_settings, get_db, set_setting
from . import agent


def create_sqlite_backup() -> str:
    """Create a consistent SQLite snapshot in /data/backups/ and retain the newest 7."""
    BACKUPS_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    dest = BACKUPS_DIR / f"loom-{stamp}.db"
    src_conn = sqlite3.connect(str(DB_PATH))
    dst_conn = sqlite3.connect(str(dest))
    try:
        src_conn.backup(dst_conn)
    finally:
        dst_conn.close()
        src_conn.close()

    backups = sorted(BACKUPS_DIR.glob("loom-*.db"))
    for old in backups[:-7]:
        old.unlink(missing_ok=True)

    set_setting("last_db_backup", datetime.now(timezone.utc).isoformat())
    return dest.name


async def send_webhook(title: str, body: str) -> tuple[bool, str]:
    """Send a notification to Discord, ntfy, or a generic HTTP webhook."""
    url = str(get_all_settings().get("webhook_url") or "").strip()
    if not url:
        return False, "Webhook URL not configured"
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            if "discord.com/api/webhooks" in url or "discordapp.com/api/webhooks" in url:
                resp = await client.post(url, json={"content": f"**{title}**\n{body[:1800]}"})
            elif "ntfy" in url:
                resp = await client.post(url, content=body[:1800].encode("utf-8"), headers={"Title": title})
            else:
                resp = await client.post(
                    url,
                    json={"title": title, "text": body[:1800], "content": f"{title}: {body[:1800]}"},
                )
        return resp.status_code < 400, f"HTTP {resp.status_code}"
    except Exception as exc:
        return False, str(exc)


async def run_automation(auto: dict[str, Any]) -> str:
    """Execute one scheduled automation in a dedicated [Auto] task."""
    now = datetime.now(timezone.utc).isoformat()
    task_id = str(uuid.uuid4())
    ws_path = str(WORKSPACES_DIR / f"auto-{task_id[:8]}")
    Path(ws_path).mkdir(parents=True, exist_ok=True)

    with get_db() as conn:
        user_row = conn.execute(
            "SELECT id, username, role, user_profile FROM users WHERE id = ?",
            (auto.get("user_id", ""),),
        ).fetchone()
        if not user_row:
            user_row = conn.execute(
                "SELECT id, username, role, user_profile FROM users ORDER BY created_at ASC LIMIT 1"
            ).fetchone()
        if not user_row:
            return ""
        user = dict(user_row)
        title = f"[Auto] {auto.get('name', 'Scheduled Task')}"
        conn.execute(
            """
            INSERT INTO tasks (id, user_id, project_id, title, workspace_path, updated_at, created_at)
            VALUES (?, ?, NULL, ?, ?, ?, ?)
            """,
            (task_id, user["id"], title, ws_path, now, now),
        )
        task_row = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()

    await agent.run_turn(
        user=user,
        task=dict(task_row),
        user_prompt=auto.get("prompt", ""),
        mode=auto.get("mode", "auto"),
    )

    automations = list(get_all_settings().get("automations") or [])
    for a in automations:
        if a.get("id") == auto.get("id"):
            a["last_run_at"] = datetime.now(timezone.utc).isoformat()
            a["last_task_id"] = task_id
    set_setting("automations", automations)
    try:
        await send_webhook(f"Loom Auto: {auto.get('name', 'Task')}", f"Completed scheduled task '{title}'.")
    except Exception:
        pass
    return task_id


async def scheduler_loop() -> None:
    """Check every 5 minutes for nightly SQLite backups and due automations."""
    await asyncio.sleep(20)
    while True:
        try:
            settings = get_all_settings()
            last_backup = settings.get("last_db_backup")
            backup_due = True
            if last_backup:
                try:
                    dt = datetime.fromisoformat(last_backup)
                    backup_due = (datetime.now(timezone.utc) - dt).total_seconds() >= 86400
                except Exception:
                    backup_due = True
            if backup_due and DB_PATH.exists():
                create_sqlite_backup()

            now_dt = datetime.now(timezone.utc)
            for auto in list(settings.get("automations") or []):
                if not auto.get("enabled", True):
                    continue
                interval_sec = max(1, int(auto.get("interval_hours", 24))) * 3600
                last_run = auto.get("last_run_at")
                due = True
                if last_run:
                    try:
                        due = (now_dt - datetime.fromisoformat(last_run)).total_seconds() >= interval_sec
                    except Exception:
                        due = True
                if due:
                    await run_automation(auto)
        except Exception:
            pass
        await asyncio.sleep(300)
