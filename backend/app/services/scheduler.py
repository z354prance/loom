"""Background scheduler for nightly SQLite backups and webhook test notifications."""

import asyncio
import sqlite3
from datetime import datetime, timezone

import httpx

from ..config import BACKUPS_DIR, DB_PATH
from ..db import get_all_settings, set_setting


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


async def scheduler_loop() -> None:
    """Check every 5 minutes for nightly SQLite backups."""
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
        except Exception:
            pass
        await asyncio.sleep(300)
