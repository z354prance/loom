"""Loom configuration and curated default model tiers."""

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent.parent
DATA_DIR = Path(os.getenv("LOOM_DATA_DIR", str(BASE_DIR / "data")))
DB_PATH = DATA_DIR / "loom.db"
PROJECTS_DIR = DATA_DIR / "projects"
WORKSPACES_DIR = DATA_DIR / "workspaces"
MEDIA_DIR = DATA_DIR / "media"
BACKUPS_DIR = DATA_DIR / "backups"

STATIC_DIR = Path(os.getenv("LOOM_STATIC_DIR", str(BASE_DIR / "frontend" / "dist")))

DEFAULT_OLLAMA_URL = os.getenv("LOOM_OLLAMA_URL", "http://localhost:11434/v1")
DEFAULT_OPENROUTER_KEY = os.getenv("LOOM_OPENROUTER_API_KEY", "")
DEFAULT_LOCAL_MODEL = os.getenv("LOOM_LOCAL_MODEL", "qwen2.5:14b")
DEFAULT_EMBED_MODEL = os.getenv("LOOM_EMBED_MODEL", "nomic-embed-text")

SESSION_COOKIE_NAME = "loom_session"
SESSION_TTL_SECONDS = 60 * 60 * 24 * 30  # 30 days

DEFAULT_TIERS = {
    "local": {
        "label": "Local (Free)",
        "primary": DEFAULT_LOCAL_MODEL,
        "fallbacks": ["google/gemini-2.5-flash-lite", "openai/gpt-4o-mini"],
    },
    "fast": {
        "label": "Fast Cloud",
        "primary": "google/gemini-2.5-flash",
        "fallbacks": ["openai/gpt-4o-mini", "anthropic/claude-3.5-haiku"],
    },
    "frontier": {
        "label": "Frontier / Code",
        "primary": "anthropic/claude-sonnet-4",
        "fallbacks": ["openai/gpt-4.1", "google/gemini-2.5-pro"],
    },
    "reasoning": {
        "label": "Deep Reasoning",
        "primary": "openai/o3-mini",
        "fallbacks": ["deepseek/deepseek-r1", "anthropic/claude-sonnet-4"],
    },
    "image": {
        "label": "Image Gen",
        "primary": "google/gemini-2.5-flash-image",
        "fallbacks": ["openai/gpt-5-image-mini", "black-forest-labs/flux.2-pro"],
    },
}

DEFAULT_SNIPPETS = [
    {"command": "review", "label": "Code Review", "prompt": "Review this code for bugs, edge cases, security issues, and clarity:"},
    {"command": "summarize", "label": "Crisp Summary", "prompt": "Summarize the key points, decisions, and action items in bullet form:"},
    {"command": "fix", "label": "Debug & Fix", "prompt": "Diagnose the root cause of this error and provide the cleanest minimal fix:"},
    {"command": "explain", "label": "Plain English", "prompt": "Explain how this works step-by-step in plain English:"},
    {"command": "docker", "label": "Unraid / Docker", "prompt": "Check this Docker/Unraid setup for networking, volume permissions, and reliability:"},
]

DEFAULT_AGENTS = [
    {
        "id": "general",
        "name": "Generalist",
        "description": "Balanced all-rounder for chat, tools, and projects",
        "mode": "auto",
        "tool_group": "all",
        "system_prompt": "",
    },
    {
        "id": "coder",
        "name": "Senior Coder",
        "description": "Frontier coding, surgical edits, and tests",
        "mode": "frontier",
        "tool_group": "workspace",
        "system_prompt": "You are a senior software engineer. Favor surgical edits, clean types, and verifying changes with tests.",
    },
    {
        "id": "homelab",
        "name": "Homelab / Unraid",
        "description": "Docker, Unraid, ZFS, and self-hosted networking",
        "mode": "auto",
        "tool_group": "all",
        "system_prompt": "You are an Unraid, Docker, ZFS, networking, and self-hosted homelab specialist. Prefer single-container solutions and clear commands.",
    },
    {
        "id": "researcher",
        "name": "Deep Researcher",
        "description": "Web search, document analysis, and cited briefs",
        "mode": "fast",
        "tool_group": "web",
        "system_prompt": "You are a thorough technical researcher. Search the web, cross-check facts, and summarize findings with clear citations.",
    },
]

DEFAULT_SETTINGS = {
    "openrouter_api_key": DEFAULT_OPENROUTER_KEY,
    "local_url": DEFAULT_OLLAMA_URL,
    "local_model": DEFAULT_LOCAL_MODEL,
    "embed_model": DEFAULT_EMBED_MODEL,
    "github_token": "",
    "bias": 3,  # 1 (Max Savings) -> 5 (Max Quality)
    "soft_task_cap_usd": 0.50,
    "tiers": DEFAULT_TIERS,
    "image_director_enabled": True,
    "mcp_servers": [],
    "snippets": DEFAULT_SNIPPETS,
    "agents": DEFAULT_AGENTS,
    "automations": [],
    "webhook_url": "",
    "last_db_backup": None,
    "smart_nudge_dismissed": False,
    "last_catalog_sync": None,
}


def ensure_directories() -> None:
    """Create persistent data directories on startup."""
    for d in (DATA_DIR, PROJECTS_DIR, WORKSPACES_DIR, MEDIA_DIR, BACKUPS_DIR):
        d.mkdir(parents=True, exist_ok=True)
