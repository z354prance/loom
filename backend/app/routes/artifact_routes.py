"""Read-only artifact & file viewing API: capabilities, /api/fs/*, and session artifact handoff."""

import base64
from datetime import datetime, timezone
import logging
from pathlib import Path
from typing import Any
from urllib.parse import quote
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel

from .. import auth
from ..config import ARTIFACT_MAX_FILE_BYTES, ARTIFACT_MAX_PER_SESSION, ARTIFACTS_DIR
from ..db import get_db
from ..services import file_policy

router = APIRouter(prefix="/api", tags=["artifacts"])
logger = logging.getLogger("loom.artifacts")

TEXT_PREVIEW_MAX_BYTES = 1_048_576


class ArtifactCreatePayload(BaseModel):
    task_id: str | None = None
    session_id: str | None = None
    title: str
    content_type: str | None = None
    path: str | None = None
    content: str | None = None
    content_base64: str | None = None


def _safe_filename(name: str) -> str:
    cleaned = "".join(c for c in (name or "file") if c.isalnum() or c in "._- ").strip()
    return cleaned or "file"


def _build_raw_response(data: bytes, content_type: str, viewer_kind: str, filename: str) -> Response:
    headers = {"X-Content-Type-Options": "nosniff"}
    safe_name = _safe_filename(filename)
    if viewer_kind == "download":
        headers["Content-Disposition"] = f'attachment; filename="{safe_name}"'
    elif viewer_kind == "html":
        # Scripts allowed inside sandboxed document; no allow-same-origin so Loom origin/cookies/APIs are unreachable
        headers["Content-Security-Policy"] = "sandbox allow-scripts"
    return Response(content=data, media_type=content_type, headers=headers)


def _artifact_row_to_dict(row: Any) -> dict[str, Any]:
    d = dict(row)
    return {
        "id": d["id"],
        "task_id": d["task_id"],
        "title": d["title"],
        "content_type": d["content_type"],
        "viewer_kind": d["viewer_kind"],
        "source_path": d["source_path"],
        "size_bytes": d["size_bytes"],
        "created_at": d["created_at"],
        "raw_url": f"/api/artifacts/{d['id']}/raw",
    }


@router.get("/capabilities")
def get_capabilities(user: dict = Depends(auth.get_current_user_or_agent)):
    """R5: Capability discovery for agents and clients."""
    roots = [str(r) for r in file_policy.get_allowed_roots()]
    return {
        "inline_images": True,
        "inline_image_extensions": list(file_policy.INLINE_IMAGE_EXTS),
        "allowed_roots": roots,
        "max_file_bytes": ARTIFACT_MAX_FILE_BYTES,
        "max_session_artifacts": ARTIFACT_MAX_PER_SESSION,
        "html_sandbox": True,
        "artifact_handoff": True,
        "read_only": True,
        "endpoints": {
            "capabilities": "GET /api/capabilities",
            "fs_meta": "GET /api/fs/meta?path=<abs_path>",
            "fs_raw": "GET /api/fs/raw?path=<abs_path>",
            "handoff": "POST /api/artifacts",
            "list_session": "GET /api/tasks/{task_id}/artifacts",
            "artifact_meta": "GET /api/artifacts/{artifact_id}",
            "artifact_raw": "GET /api/artifacts/{artifact_id}/raw",
        },
    }


@router.get("/fs/meta")
async def fs_meta(
    path: str = Query(...),
    user: dict = Depends(auth.get_current_user),
):
    """R2: Validate path, sniff content type, and return viewer metadata (or read-only directory listing)."""
    resolved = file_policy.validate_path_strict(path, allow_dir=True)
    if resolved.is_dir():
        allowed_roots = file_policy.get_allowed_roots()
        entries: list[dict[str, Any]] = []
        try:
            children = list(resolved.iterdir())
        except PermissionError:
            raise HTTPException(status_code=403, detail="Access refused: permission denied")
        except OSError as exc:
            raise HTTPException(status_code=500, detail=f"Could not list directory: {exc}")

        for child in children:
            name = child.name
            if not name or name.startswith("."):
                continue
            if file_policy.is_credential_path(str(child)):
                continue
            try:
                child_resolved = child.resolve(strict=True)
            except OSError:
                continue
            if file_policy.is_credential_path(str(child_resolved)):
                continue
            if not any(child_resolved == root or root in child_resolved.parents for root in allowed_roots):
                continue
            try:
                cst = child_resolved.stat()
            except OSError:
                continue
            is_dir = child_resolved.is_dir()
            entries.append(
                {
                    "name": name,
                    "path": str(child_resolved),
                    "is_dir": is_dir,
                    "size_bytes": 0 if is_dir else cst.st_size,
                    "modified_at": datetime.fromtimestamp(cst.st_mtime, tz=timezone.utc).isoformat(),
                }
            )

        entries.sort(key=lambda e: (not e["is_dir"], e["name"].lower()))
        truncated = len(entries) > 200
        entries = entries[:200]

        parent = resolved.parent
        parent_path: str | None = None
        if parent != resolved and any(parent == root or root in parent.parents for root in allowed_roots):
            parent_path = str(parent)

        st = resolved.stat()
        logger.info("fs_meta dir path=%s entries=%d truncated=%s", resolved, len(entries), truncated)
        return {
            "path": str(resolved),
            "name": resolved.name or str(resolved),
            "content_type": "inode/directory",
            "viewer_kind": "directory",
            "size_bytes": 0,
            "modified_at": datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(),
            "raw_url": "",
            "text": None,
            "parent_path": parent_path,
            "entries": entries,
            "truncated": truncated,
        }

    data = await file_policy.read_file_bounded(resolved)
    content_type, viewer_kind = file_policy.sniff_content(data, resolved.name)
    st = resolved.stat()
    logger.info("fs_meta path=%s size=%d type=%s kind=%s", resolved, st.st_size, content_type, viewer_kind)

    text_preview: str | None = None
    if viewer_kind in {"markdown", "text", "html"} and len(data) <= TEXT_PREVIEW_MAX_BYTES:
        text_preview = data.decode("utf-8", errors="replace")

    return {
        "path": str(resolved),
        "name": resolved.name,
        "content_type": content_type,
        "viewer_kind": viewer_kind,
        "size_bytes": len(data),
        "modified_at": datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(),
        "raw_url": f"/api/fs/raw?path={quote(str(resolved), safe='')}",
        "text": text_preview,
    }


@router.get("/fs/raw")
async def fs_raw(
    path: str = Query(...),
    inline_image: int = Query(default=0),
    user: dict = Depends(auth.get_current_user),
):
    """R1/R2: Stream validated file bytes with sniffed Content-Type and security headers."""
    resolved = file_policy.validate_path_strict(path)
    data = await file_policy.read_file_bounded(resolved)
    content_type, viewer_kind = file_policy.sniff_content(data, resolved.name)
    logger.info("fs_raw path=%s size=%d type=%s kind=%s inline=%d", resolved, len(data), content_type, viewer_kind, inline_image)

    if inline_image and viewer_kind != "image":
        raise HTTPException(
            status_code=415,
            detail="File is not a supported inline image (png, jpg, jpeg, gif, webp, bmp)",
        )

    return _build_raw_response(data, content_type, viewer_kind, resolved.name)


@router.post("/artifacts")
async def create_artifact(
    payload: ArtifactCreatePayload,
    user: dict = Depends(auth.get_current_user_or_agent),
):
    """R4: Explicit artifact handoff API (path-backed or inline bytes/text)."""
    raw_task_id = (payload.task_id or payload.session_id or "").strip()
    if raw_task_id.startswith("loom-"):
        raw_task_id = raw_task_id[5:]
    if not raw_task_id:
        raise HTTPException(status_code=400, detail="task_id or session_id is required")

    title = payload.title.strip()
    if not title:
        raise HTTPException(status_code=400, detail="title is required")

    with get_db() as conn:
        task_row = conn.execute("SELECT id, user_id FROM tasks WHERE id = ?", (raw_task_id,)).fetchone()
        if not task_row:
            raise HTTPException(status_code=404, detail="Session/task not found")
        cnt_row = conn.execute(
            "SELECT COUNT(*) AS cnt FROM artifacts WHERE task_id = ?",
            (raw_task_id,),
        ).fetchone()
        if cnt_row and int(cnt_row["cnt"]) >= ARTIFACT_MAX_PER_SESSION:
            raise HTTPException(
                status_code=429,
                detail=f"Session artifact limit reached ({ARTIFACT_MAX_PER_SESSION})",
            )

    sources_given = sum(
        bool(v) for v in (payload.path, payload.content is not None, payload.content_base64 is not None)
    )
    if sources_given != 1:
        raise HTTPException(
            status_code=400,
            detail="Provide exactly one of: path, content, or content_base64",
        )

    artifact_id = str(uuid.uuid4())
    source_path = ""
    stored_filename = ""

    if payload.path:
        resolved = file_policy.validate_path_strict(payload.path)
        data = await file_policy.read_file_bounded(resolved)
        content_type, viewer_kind = file_policy.sniff_content(data, resolved.name)
        source_path = str(resolved)
        size_bytes = len(data)
    else:
        if payload.content_base64 is not None:
            try:
                data = base64.b64decode(payload.content_base64, validate=True)
            except Exception:
                raise HTTPException(status_code=400, detail="Invalid content_base64 payload")
        else:
            data = (payload.content or "").encode("utf-8")

        if len(data) > ARTIFACT_MAX_FILE_BYTES:
            mb = ARTIFACT_MAX_FILE_BYTES / (1024 * 1024)
            raise HTTPException(status_code=413, detail=f"Artifact exceeds maximum allowed size ({mb:.0f} MB)")

        content_type, viewer_kind = file_policy.sniff_content(data, title)
        ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
        stored_filename = f"{artifact_id}.bin"
        (ARTIFACTS_DIR / stored_filename).write_bytes(data)
        size_bytes = len(data)

    now = datetime.now(timezone.utc).isoformat()
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO artifacts (
                id, task_id, user_id, title, content_type, viewer_kind,
                source_path, stored_filename, size_bytes, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                artifact_id,
                raw_task_id,
                task_row["user_id"],
                title,
                content_type,
                viewer_kind,
                source_path,
                stored_filename,
                size_bytes,
                now,
            ),
        )

    logger.info(
        "artifact_created id=%s task=%s title=%s size=%d type=%s kind=%s",
        artifact_id,
        raw_task_id,
        title,
        size_bytes,
        content_type,
        viewer_kind,
    )
    return {
        "id": artifact_id,
        "task_id": raw_task_id,
        "title": title,
        "content_type": content_type,
        "viewer_kind": viewer_kind,
        "source_path": source_path,
        "size_bytes": size_bytes,
        "created_at": now,
        "raw_url": f"/api/artifacts/{artifact_id}/raw",
    }


@router.get("/tasks/{task_id}/artifacts")
def list_task_artifacts(
    task_id: str,
    user: dict = Depends(auth.get_current_user_or_agent),
):
    """R7: List session artifacts newest first."""
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT id, task_id, title, content_type, viewer_kind, source_path, size_bytes, created_at
            FROM artifacts
            WHERE task_id = ?
            ORDER BY created_at DESC, rowid DESC
            """,
            (task_id,),
        ).fetchall()
    return [_artifact_row_to_dict(r) for r in rows]


async def _load_artifact_bytes(row: Any) -> tuple[bytes, str, str, str]:
    if row["source_path"]:
        # Re-validate source_path strictly on every read so later symlink swaps cannot escape
        resolved = file_policy.validate_path_strict(row["source_path"])
        data = await file_policy.read_file_bounded(resolved)
        content_type, viewer_kind = file_policy.sniff_content(data, resolved.name)
        return data, content_type, viewer_kind, resolved.name

    stored_name = row["stored_filename"] or ""
    base = ARTIFACTS_DIR.resolve()
    target = (base / stored_name).resolve()
    if not stored_name or target.parent != base or not target.is_file():
        raise HTTPException(status_code=404, detail="Artifact data not found")
    data = await file_policy.read_file_bounded(target)
    content_type, viewer_kind = file_policy.sniff_content(data, row["title"])
    return data, content_type, viewer_kind, row["title"]


@router.get("/artifacts/{artifact_id}")
async def get_artifact_meta(
    artifact_id: str,
    user: dict = Depends(auth.get_current_user),
):
    with get_db() as conn:
        row = conn.execute(
            "SELECT * FROM artifacts WHERE id = ?",
            (artifact_id,),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Artifact not found")

    data, content_type, viewer_kind, name = await _load_artifact_bytes(row)
    text_preview: str | None = None
    if viewer_kind in {"markdown", "text", "html"} and len(data) <= TEXT_PREVIEW_MAX_BYTES:
        text_preview = data.decode("utf-8", errors="replace")

    out = _artifact_row_to_dict(row)
    out.update(
        {
            "name": name,
            "content_type": content_type,
            "viewer_kind": viewer_kind,
            "size_bytes": len(data),
            "text": text_preview,
        }
    )
    return out


@router.get("/artifacts/{artifact_id}/raw")
async def get_artifact_raw(
    artifact_id: str,
    user: dict = Depends(auth.get_current_user),
):
    with get_db() as conn:
        row = conn.execute(
            "SELECT * FROM artifacts WHERE id = ?",
            (artifact_id,),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Artifact not found")

    data, content_type, viewer_kind, name = await _load_artifact_bytes(row)
    logger.info("artifact_raw id=%s size=%d type=%s kind=%s", artifact_id, len(data), content_type, viewer_kind)
    return _build_raw_response(data, content_type, viewer_kind, name)
