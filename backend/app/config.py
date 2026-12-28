"""Thin-Loom configuration defaults."""

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent.parent
DATA_DIR = Path(os.getenv("LOOM_DATA_DIR", str(BASE_DIR / "data")))
DB_PATH = DATA_DIR / "loom.db"
PROJECTS_DIR = DATA_DIR / "projects"
WORKSPACES_DIR = DATA_DIR / "workspaces"
MEDIA_DIR = DATA_DIR / "media"
ARTIFACTS_DIR = DATA_DIR / "artifacts"
BACKUPS_DIR = DATA_DIR / "backups"

STATIC_DIR = Path(os.getenv("LOOM_STATIC_DIR", str(BASE_DIR / "frontend" / "dist")))
_mac_hermes = Path.home() / ".hermes"
HERMES_DATA_DIR = Path(
    os.getenv(
        "LOOM_HERMES_DATA_DIR",
        str(_mac_hermes) if _mac_hermes.exists() else "/Users/jerrybrewer/.hermes",
    )
)

DEFAULT_HERMES_URL = os.getenv("LOOM_HERMES_URL", "http://127.0.0.1:8642/v1")
DEFAULT_HERMES_API_KEY = os.getenv("LOOM_HERMES_API_KEY", "")
DEFAULT_HERMES_MODEL = os.getenv("LOOM_HERMES_MODEL", "")
DEFAULT_HINDSIGHT_API_URL = os.getenv("LOOM_HINDSIGHT_API_URL", "http://127.0.0.1:8888")
DEFAULT_OBSIDIAN_URL = os.getenv("LOOM_OBSIDIAN_URL", "obsidian://open?vault=vault")

DEFAULT_OLLAMA_URL = os.getenv("LOOM_OLLAMA_URL", "http://127.0.0.1:8000/v1")
DEFAULT_OPENROUTER_KEY = os.getenv("LOOM_OPENROUTER_API_KEY", "")
DEFAULT_LOCAL_MODEL = os.getenv("LOOM_LOCAL_MODEL", "Qwen3.5-9B-8bit")
DEFAULT_AUTO_COMPACT_TOKENS = int(os.getenv("LOOM_AUTO_COMPACT_TOKENS", "8000"))

_mac_vault = Path.home() / "Obsidian" / "vault"
DEFAULT_OBSIDIAN_VAULT_PATH = os.getenv(
    "LOOM_OBSIDIAN_VAULT_PATH",
    str(_mac_vault) if _mac_vault.exists() else "/Users/jerrybrewer/Obsidian/vault",
)

SESSION_COOKIE_NAME = "loom_session"
SESSION_TTL_SECONDS = 60 * 60 * 24 * 30  # 30 days

DEFAULT_SNIPPETS = [
    {"command": "review", "label": "Code Review", "prompt": "Review this code for bugs, edge cases, security issues, and clarity:"},
    {"command": "summarize", "label": "Crisp Summary", "prompt": "Summarize the key points, decisions, and action items in bullet form:"},
    {"command": "fix", "label": "Debug & Fix", "prompt": "Diagnose the root cause of this error and provide the cleanest minimal fix:"},
    {"command": "explain", "label": "Plain English", "prompt": "Explain how this works step-by-step in plain English:"},
    {"command": "vault", "label": "Save to Obsidian", "prompt": f"Write a clean structured Markdown summary to {DEFAULT_OBSIDIAN_VAULT_PATH.rstrip('/')}/ with:"},
]

ARTIFACT_MAX_FILE_BYTES = int(os.getenv("LOOM_ARTIFACT_MAX_BYTES", str(5 * 1024 * 1024)))
ARTIFACT_MAX_PER_SESSION = int(os.getenv("LOOM_ARTIFACT_MAX_PER_SESSION", "50"))
ARTIFACT_READ_TIMEOUT_S = float(os.getenv("LOOM_ARTIFACT_READ_TIMEOUT_S", "5.0"))

_raw_extra_roots = os.getenv("LOOM_ARTIFACT_EXTRA_ROOTS", "").strip()
DEFAULT_ARTIFACT_EXTRA_ROOTS: list[str] = (
    [p.strip() for p in _raw_extra_roots.split(",") if p.strip()]
    if _raw_extra_roots
    else [str(HERMES_DATA_DIR)]
)

DEFAULT_SETTINGS = {
    "openrouter_api_key": DEFAULT_OPENROUTER_KEY,
    "hermes_url": DEFAULT_HERMES_URL,
    "hermes_api_key": DEFAULT_HERMES_API_KEY,
    **({"hermes_default_model": DEFAULT_HERMES_MODEL} if DEFAULT_HERMES_MODEL else {}),
    "hindsight_api_url": DEFAULT_HINDSIGHT_API_URL,
    "obsidian_url": DEFAULT_OBSIDIAN_URL,
    "local_url": DEFAULT_OLLAMA_URL,
    "local_model": DEFAULT_LOCAL_MODEL,
    "soft_task_cap_usd": 0.50,
    "auto_compact_tokens": DEFAULT_AUTO_COMPACT_TOKENS,
    "obsidian_vault_path": DEFAULT_OBSIDIAN_VAULT_PATH,
    "artifact_extra_roots": DEFAULT_ARTIFACT_EXTRA_ROOTS,
    "snippets": DEFAULT_SNIPPETS,
    "webhook_url": "",
    "last_db_backup": None,
    "last_catalog_sync": None,
}


def ensure_directories() -> None:
    """Create persistent data directories on startup."""
    for d in (DATA_DIR, PROJECTS_DIR, WORKSPACES_DIR, MEDIA_DIR, ARTIFACTS_DIR, BACKUPS_DIR):
        d.mkdir(parents=True, exist_ok=True)
