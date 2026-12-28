"""Built-in Obsidian vault file browser and Hindsight memory explorer API routes."""

from datetime import datetime, timezone
import json
from pathlib import Path
from typing import Any
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse
import httpx
from pydantic import BaseModel

from .. import auth
from ..config import DEFAULT_HINDSIGHT_API_URL, DEFAULT_OBSIDIAN_VAULT_PATH
from ..db import get_all_settings

router = APIRouter(prefix="/api", tags=["knowledge"])

EDITABLE_EXTS = {".md", ".txt", ".csv", ".json", ".yaml", ".yml"}
READABLE_EXTS = EDITABLE_EXTS | {".log"}
VAULT_MEDIA_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"}
SEARCHABLE_MAX_BYTES = 256_000
READ_MAX_BYTES = 1_048_576


class ObsidianWritePayload(BaseModel):
    path: str
    content: str


class HindsightRecallPayload(BaseModel):
    bank: str = "personal"
    query: str


class HindsightRetainPayload(BaseModel):
    bank: str = "personal"
    content: str
    context: str = "loom-manual"


def _get_vault_root() -> Path:
    s = get_all_settings()
    raw = str(s.get("obsidian_vault_path") or DEFAULT_OBSIDIAN_VAULT_PATH).strip()
    return Path(raw).expanduser().resolve()


def _resolve_vault_file(vault_root: Path, rel_path: str) -> tuple[Path, str]:
    cleaned = (rel_path or "").replace("\\", "/").strip().lstrip("/")
    if not cleaned:
        raise HTTPException(status_code=400, detail="File path is required")
    parts = [p for p in cleaned.split("/") if p]
    if not parts:
        raise HTTPException(status_code=400, detail="File path is required")
    for part in parts:
        if part in {".", ".."} or part.startswith("."):
            raise HTTPException(status_code=403, detail="Access to hidden or parent paths is not allowed")

    rel_posix = "/".join(parts)
    target = (vault_root / rel_posix).resolve()
    if target != vault_root and vault_root not in target.parents:
        raise HTTPException(status_code=403, detail="Path escapes Obsidian vault")
    return target, rel_posix


def _iso_utc(ts: float) -> str:
    return datetime.fromtimestamp(ts, tz=timezone.utc).isoformat()


def _make_snippet(text: str, needle: str) -> str:
    idx = text.lower().find(needle)
    if idx < 0:
        return ""
    start = max(0, idx - 48)
    end = min(len(text), idx + len(needle) + 80)
    snippet = text[start:end].replace("\r", " ").replace("\n", " ").strip()
    if start > 0:
        snippet = "…" + snippet
    if end < len(text):
        snippet = snippet + "…"
    return snippet


def _get_hindsight_api_base() -> str:
    s = get_all_settings()
    base = str(s.get("hindsight_api_url") or DEFAULT_HINDSIGHT_API_URL).strip().rstrip("/")
    if not base:
        raise HTTPException(status_code=400, detail="Hindsight API URL is not configured")
    return base


def _safe_bank(bank: str) -> str:
    cleaned = (bank or "personal").strip()
    if not cleaned:
        cleaned = "personal"
    return quote(cleaned, safe="")


@router.get("/obsidian/files")
def list_obsidian_files(
    q: str = Query(default=""),
    user: dict = Depends(auth.get_current_user),
):
    vault_root = _get_vault_root()
    if not vault_root.exists() or not vault_root.is_dir():
        return {
            "vault_path": str(vault_root),
            "vault_name": vault_root.name or "vault",
            "exists": False,
            "files": [],
        }

    needle = q.strip().lower()
    files: list[dict[str, Any]] = []

    for candidate in vault_root.rglob("*"):
        if not candidate.is_file():
            continue
        try:
            rel = candidate.relative_to(vault_root)
        except ValueError:
            continue
        if any(part.startswith(".") for part in rel.parts):
            continue
        ext = candidate.suffix.lower()
        if ext not in READABLE_EXTS:
            continue
        try:
            st = candidate.stat()
        except OSError:
            continue

        rel_posix = rel.as_posix()
        parent_posix = rel.parent.as_posix()
        if parent_posix == ".":
            parent_posix = ""

        snippet = ""
        if needle:
            if needle not in rel_posix.lower():
                if ext in EDITABLE_EXTS or ext == ".log":
                    if st.st_size <= SEARCHABLE_MAX_BYTES:
                        try:
                            text = candidate.read_text(encoding="utf-8", errors="replace")
                            if needle not in text.lower():
                                continue
                            snippet = _make_snippet(text, needle)
                        except OSError:
                            continue
                    else:
                        continue
                else:
                    continue

        item: dict[str, Any] = {
            "path": rel_posix,
            "name": candidate.name,
            "folder": parent_posix,
            "ext": ext,
            "size": st.st_size,
            "modified_at": _iso_utc(st.st_mtime),
            "editable": ext in EDITABLE_EXTS,
        }
        if snippet:
            item["snippet"] = snippet
        files.append(item)

    files.sort(key=lambda x: x["modified_at"], reverse=True)
    return {
        "vault_path": str(vault_root),
        "vault_name": vault_root.name or "vault",
        "exists": True,
        "files": files,
    }


@router.get("/obsidian/file")
def read_obsidian_file(
    path: str = Query(...),
    user: dict = Depends(auth.get_current_user),
):
    vault_root = _get_vault_root()
    target, rel_posix = _resolve_vault_file(vault_root, path)
    if not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="File not found")

    ext = target.suffix.lower()
    if ext not in EDITABLE_EXTS and ext != ".log":
        raise HTTPException(status_code=400, detail=f"Preview not supported for {ext or 'this'} files")

    st = target.stat()
    if st.st_size > READ_MAX_BYTES:
        raise HTTPException(status_code=413, detail="File is too large to open in the editor (max 1 MB)")

    try:
        content = target.read_text(encoding="utf-8", errors="replace")
    except OSError as exc:
        raise HTTPException(status_code=500, detail=f"Could not read file: {exc}")

    return {
        "path": rel_posix,
        "name": target.name,
        "content": content,
        "size": st.st_size,
        "modified_at": _iso_utc(st.st_mtime),
    }


@router.put("/obsidian/file")
def write_obsidian_file(
    payload: ObsidianWritePayload,
    user: dict = Depends(auth.get_current_user),
):
    vault_root = _get_vault_root()
    if not vault_root.exists():
        raise HTTPException(status_code=404, detail=f"Obsidian vault path not found: {vault_root}")

    target, rel_posix = _resolve_vault_file(vault_root, payload.path)
    ext = target.suffix.lower()
    if ext not in EDITABLE_EXTS:
        raise HTTPException(status_code=400, detail=f"Editing is only allowed for {', '.join(sorted(EDITABLE_EXTS))}")

    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        # Re-verify after parent creation in case of symlinks
        resolved_parent = target.parent.resolve()
        if resolved_parent != vault_root and vault_root not in resolved_parent.parents:
            raise HTTPException(status_code=403, detail="Path escapes Obsidian vault")
        target.write_text(payload.content, encoding="utf-8")
        st = target.stat()
    except HTTPException:
        raise
    except OSError as exc:
        raise HTTPException(status_code=500, detail=f"Could not save file: {exc}")

    return {
        "ok": True,
        "path": rel_posix,
        "size": st.st_size,
        "modified_at": _iso_utc(st.st_mtime),
    }


@router.get("/obsidian/media/{rel_path:path}")
def serve_obsidian_media(rel_path: str, user: dict = Depends(auth.get_current_user)):
    """Serve read-only image files from inside the Obsidian vault for inline MEDIA: rendering."""
    vault_root = _get_vault_root()
    target, _ = _resolve_vault_file(vault_root, rel_path)
    if target.suffix.lower() not in VAULT_MEDIA_EXTS:
        raise HTTPException(status_code=400, detail="Unsupported media type")
    if not target.is_file():
        raise HTTPException(status_code=404, detail="Not found")
    return FileResponse(str(target))


def _normalize_banks(raw: Any) -> list[dict[str, str]]:
    source = raw.get("banks", []) if isinstance(raw, dict) else (raw if isinstance(raw, list) else [])
    banks: list[dict[str, str]] = []
    for entry in source:
        if isinstance(entry, str):
            bid = entry.strip()
            if bid:
                banks.append({"id": bid, "name": bid})
        elif isinstance(entry, dict):
            bid = str(entry.get("bank_id") or entry.get("id") or entry.get("name") or "").strip()
            name = str(entry.get("name") or bid).strip()
            if bid:
                banks.append({"id": bid, "name": name or bid})
    if not banks:
        banks = [{"id": "personal", "name": "personal"}]
    return banks


@router.get("/hindsight/banks")
async def list_hindsight_banks(user: dict = Depends(auth.get_current_user)):
    base = _get_hindsight_api_base()
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            r = await client.get(f"{base}/v1/default/banks")
            r.raise_for_status()
            data = r.json()
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Hindsight unreachable at {base}: {exc}")

    return {"online": True, "banks": _normalize_banks(data)}


def _normalize_memory_item(raw: Any, idx: int) -> dict[str, Any]:
    if not isinstance(raw, dict):
        return {
            "id": f"mem-{idx}",
            "text": str(raw),
            "fact_type": "fact",
            "state": "",
            "context": "",
            "entities": [],
            "occurred_at": "",
        }
    text_val = raw.get("text")
    if text_val is None:
        text_val = raw.get("content")
    text = text_val if isinstance(text_val, str) else ("" if text_val is None else str(text_val))

    ctx_val = raw.get("context")
    if ctx_val is None:
        context = ""
    elif isinstance(ctx_val, str):
        context = ctx_val
    else:
        try:
            context = json.dumps(ctx_val, ensure_ascii=False)
        except Exception:
            context = str(ctx_val)

    ents_raw = raw.get("entities")
    entities: list[str] = []
    if isinstance(ents_raw, str):
        entities = [e.strip() for e in ents_raw.split(",") if e.strip()]
    elif isinstance(ents_raw, list):
        for e in ents_raw:
            if isinstance(e, str):
                s = e.strip()
                if s:
                    entities.append(s)
            elif isinstance(e, dict):
                s = str(e.get("name") or e.get("text") or e.get("canonical_name") or "").strip()
                if s:
                    entities.append(s)

    return {
        "id": str(raw.get("id") or raw.get("memory_id") or f"mem-{idx}"),
        "text": text,
        "fact_type": str(raw.get("fact_type") or raw.get("type") or "fact"),
        "state": str(raw.get("state") or ""),
        "context": context,
        "entities": entities,
        "occurred_at": str(
            raw.get("occurred_at")
            or raw.get("mentioned_at")
            or raw.get("created_at")
            or raw.get("updated_at")
            or raw.get("edited_at")
            or ""
        ),
    }


@router.get("/hindsight/memories")
async def list_hindsight_memories(
    bank: str = Query(default="personal"),
    q: str = Query(default=""),
    type: str = Query(default=""),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    user: dict = Depends(auth.get_current_user),
):
    base = _get_hindsight_api_base()
    params: dict[str, Any] = {"limit": limit, "offset": offset}
    if q.strip():
        params["q"] = q.strip()
    if type.strip() and type.strip().lower() != "all":
        params["type"] = type.strip().lower()

    url = f"{base}/v1/default/banks/{_safe_bank(bank)}/memories/list"
    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            r = await client.get(url, params=params)
            r.raise_for_status()
            data = r.json()
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to list Hindsight memories: {exc}")

    if isinstance(data, list):
        raw_items = data
        total = len(data)
    elif isinstance(data, dict):
        raw_items = data.get("items") or data.get("memories") or []
        total = data.get("total")
    else:
        raw_items = []
        total = 0

    items = [_normalize_memory_item(m, i) for i, m in enumerate(raw_items)] if isinstance(raw_items, list) else []
    return {"bank": bank, "items": items, "total": total}


@router.post("/hindsight/recall")
async def recall_hindsight_memories(
    payload: HindsightRecallPayload,
    user: dict = Depends(auth.get_current_user),
):
    query = payload.query.strip()
    if not query:
        raise HTTPException(status_code=400, detail="Query is required")

    base = _get_hindsight_api_base()
    url = f"{base}/v1/default/banks/{_safe_bank(payload.bank)}/memories/recall"
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            r = await client.post(url, json={"query": query})
            r.raise_for_status()
            data = r.json()
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to recall Hindsight memories: {exc}")

    if isinstance(data, list):
        raw_items = data
    elif isinstance(data, dict):
        raw_items = data.get("results") or data.get("memories") or data.get("items") or []
    else:
        raw_items = []

    items = [_normalize_memory_item(m, i) for i, m in enumerate(raw_items)] if isinstance(raw_items, list) else []
    return {"bank": payload.bank, "query": query, "items": items}


@router.post("/hindsight/retain")
async def retain_hindsight_memory(
    payload: HindsightRetainPayload,
    user: dict = Depends(auth.get_current_user),
):
    content = payload.content.strip()
    if not content:
        raise HTTPException(status_code=400, detail="Memory content is required")

    base = _get_hindsight_api_base()
    url = f"{base}/v1/default/banks/{_safe_bank(payload.bank)}/memories"
    body = {"items": [{"content": content, "context": payload.context.strip() or "loom-manual"}]}
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            r = await client.post(url, json=body)
            r.raise_for_status()
            data = r.json()
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to retain Hindsight memory: {exc}")

    return {"ok": True, "bank": payload.bank, "response": data}


@router.delete("/hindsight/memories/{memory_id}")
async def delete_hindsight_memory(
    memory_id: str,
    bank: str = Query(default="personal"),
    user: dict = Depends(auth.get_current_user),
):
    base = _get_hindsight_api_base()
    url = f"{base}/v1/default/banks/{_safe_bank(bank)}/memories/{quote(memory_id, safe='')}"
    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            r = await client.delete(url)
            if r.status_code == 405:
                r = await client.patch(url, json={"state": "invalidated"})
            r.raise_for_status()
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to delete Hindsight memory: {exc}")

    return {"ok": True, "id": memory_id}
