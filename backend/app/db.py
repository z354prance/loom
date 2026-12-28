"""SQLite persistence layer (WAL mode) for Loom."""

import json
import sqlite3
from contextlib import contextmanager
from typing import Iterator

from .config import DB_PATH, DEFAULT_SETTINGS, ensure_directories


@contextmanager
def get_db() -> Iterator[sqlite3.Connection]:
    """Yield a SQLite connection configured with WAL mode and Row factory."""
    ensure_directories()
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False, timeout=30.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    """Initialize all Loom database tables and default settings."""
    with get_db() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                username TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'admin',
                user_profile TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                expires_at REAL NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS projects (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                name TEXT NOT NULL,
                repo_url TEXT NOT NULL DEFAULT '',
                workspace_path TEXT NOT NULL,
                branch TEXT NOT NULL DEFAULT 'main',
                shared_memory TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS tasks (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                project_id TEXT,
                title TEXT NOT NULL,
                workspace_path TEXT NOT NULL,
                total_cost_usd REAL NOT NULL DEFAULT 0.0,
                route_label TEXT NOT NULL DEFAULT 'Auto · Ready',
                compacted_summary TEXT NOT NULL DEFAULT '',
                compacted_up_to_idx INTEGER NOT NULL DEFAULT 0,
                canvas_json TEXT NOT NULL DEFAULT '{"type":"none"}',
                preview_url TEXT NOT NULL DEFAULT '',
                hermes_response_id TEXT NOT NULL DEFAULT '',
                archived INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
            );

            CREATE TABLE IF NOT EXISTS messages (
                id TEXT PRIMARY KEY,
                task_id TEXT NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                model_used TEXT NOT NULL DEFAULT '',
                cost_usd REAL NOT NULL DEFAULT 0.0,
                cached_pct INTEGER NOT NULL DEFAULT 0,
                tool_logs_json TEXT NOT NULL DEFAULT '[]',
                approval_json TEXT,
                undone INTEGER NOT NULL DEFAULT 0,
                git_sha TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS cost_ledger (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                task_id TEXT NOT NULL,
                generation_id TEXT NOT NULL DEFAULT '',
                model TEXT NOT NULL,
                prompt_tokens INTEGER NOT NULL DEFAULT 0,
                cached_tokens INTEGER NOT NULL DEFAULT 0,
                completion_tokens INTEGER NOT NULL DEFAULT 0,
                cost_usd REAL NOT NULL DEFAULT 0.0,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS model_catalog (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                context_length INTEGER NOT NULL DEFAULT 0,
                prompt_price REAL NOT NULL DEFAULT 0.0,
                completion_price REAL NOT NULL DEFAULT 0.0,
                supports_tools INTEGER NOT NULL DEFAULT 0,
                supports_vision INTEGER NOT NULL DEFAULT 0,
                supports_cache INTEGER NOT NULL DEFAULT 0,
                raw_json TEXT NOT NULL DEFAULT '{}'
            );

            CREATE TABLE IF NOT EXISTS artifacts (
                id TEXT PRIMARY KEY,
                task_id TEXT NOT NULL,
                user_id TEXT NOT NULL,
                title TEXT NOT NULL,
                content_type TEXT NOT NULL,
                viewer_kind TEXT NOT NULL,
                source_path TEXT NOT NULL DEFAULT '',
                stored_filename TEXT NOT NULL DEFAULT '',
                size_bytes INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_artifacts_task_created
                ON artifacts(task_id, created_at DESC);
            """
        )
        conn.execute("DROP TABLE IF EXISTS memories")
        for k, v in DEFAULT_SETTINGS.items():
            conn.execute(
                "INSERT OR IGNORE INTO settings (key, value_json) VALUES (?, ?)",
                (k, json.dumps(v)),
            )
        # Idempotent one-time cleanup of stale Unraid-era settings rows
        conn.execute("DELETE FROM settings WHERE key = 'hindsight_url'")
        conn.execute(
            "DELETE FROM settings WHERE key = 'obsidian_url' AND value_json = ?",
            (json.dumps("http://10.0.0.91:3000"),),
        )
        conn.execute(
            "INSERT OR IGNORE INTO settings (key, value_json) VALUES ('obsidian_url', ?)",
            (json.dumps(DEFAULT_SETTINGS["obsidian_url"]),),
        )
        conn.execute(
            "DELETE FROM settings WHERE key = 'hermes_default_model' AND value_json = ?",
            (json.dumps(""),),
        )
        conn.execute(
            "UPDATE settings SET value_json = ? WHERE key = 'hermes_url' AND value_json = ?",
            (json.dumps(DEFAULT_SETTINGS["hermes_url"]), json.dumps("http://10.0.0.90:8642/v1")),
        )
        conn.execute(
            "UPDATE settings SET value_json = ? WHERE key = 'local_url' AND value_json = ?",
            (json.dumps(DEFAULT_SETTINGS["local_url"]), json.dumps("http://10.0.0.7:11434/v1")),
        )
        conn.execute(
            "UPDATE settings SET value_json = ? WHERE key = 'local_model' AND value_json = ?",
            (json.dumps(DEFAULT_SETTINGS["local_model"]), json.dumps("qwen3.5:9b")),
        )
        conn.execute(
            "UPDATE settings SET value_json = ? WHERE key = 'obsidian_vault_path' AND value_json = ?",
            (json.dumps(DEFAULT_SETTINGS["obsidian_vault_path"]), json.dumps("/vault")),
        )
        conn.execute(
            "UPDATE settings SET value_json = ? WHERE key = 'soft_task_cap_usd' AND value_json IN ('99.0', '99')",
            (json.dumps(0.50),),
        )
        snip_row = conn.execute("SELECT value_json FROM settings WHERE key = 'snippets'").fetchone()
        if snip_row and snip_row["value_json"]:
            try:
                snips = json.loads(snip_row["value_json"])
                if isinstance(snips, list):
                    vault_prefix = f"{str(DEFAULT_SETTINGS['obsidian_vault_path']).rstrip('/')}/"
                    changed = False
                    for item in snips:
                        if isinstance(item, dict) and isinstance(item.get("prompt"), str) and "/vault/" in item["prompt"]:
                            item["prompt"] = item["prompt"].replace("/vault/", vault_prefix)
                            changed = True
                    if changed:
                        conn.execute(
                            "UPDATE settings SET value_json = ? WHERE key = 'snippets'",
                            (json.dumps(snips),),
                        )
            except Exception:
                pass
        try:
            conn.execute("ALTER TABLE tasks ADD COLUMN archived INTEGER NOT NULL DEFAULT 0")
        except sqlite3.OperationalError:
            pass
        try:
            conn.execute("ALTER TABLE projects ADD COLUMN shared_memory TEXT NOT NULL DEFAULT ''")
        except sqlite3.OperationalError:
            pass
        try:
            conn.execute("ALTER TABLE tasks ADD COLUMN preview_url TEXT NOT NULL DEFAULT ''")
        except sqlite3.OperationalError:
            pass
        try:
            conn.execute("ALTER TABLE tasks ADD COLUMN hermes_response_id TEXT NOT NULL DEFAULT ''")
        except sqlite3.OperationalError:
            pass


def get_all_settings() -> dict:
    """Return merged settings dictionary from SQLite."""
    out = dict(DEFAULT_SETTINGS)
    with get_db() as conn:
        rows = conn.execute("SELECT key, value_json FROM settings").fetchall()
        for row in rows:
            try:
                out[row["key"]] = json.loads(row["value_json"])
            except json.JSONDecodeError:
                pass
    return out


def set_setting(key: str, value: object) -> None:
    """Persist a single setting key in SQLite."""
    with get_db() as conn:
        conn.execute(
            "INSERT INTO settings (key, value_json) VALUES (?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
            (key, json.dumps(value)),
        )
