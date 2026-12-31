"""Projects, Tasks, Hermes chat turns, live /preview registration, files, git, and search routes."""

import json
import shutil
import subprocess
import uuid
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from .. import auth
from ..config import DEFAULT_HERMES_URL, MEDIA_DIR, PROJECTS_DIR, WORKSPACES_DIR
from ..db import get_all_settings, get_db
from ..services import agent, file_policy, run_manager
from ..providers import hermes
from ..tools import workspace

router = APIRouter(prefix="/api", tags=["chat"])


class CreateProjectPayload(BaseModel):
    name: str
    repo_url: str = ""


class ProjectMemoryPayload(BaseModel):
    shared_memory: str


class CompactPayload(BaseModel):
    save_to_project: bool = False


class CreateTaskPayload(BaseModel):
    title: str = "New Task"
    project_id: str | None = None


class SendMessagePayload(BaseModel):
    prompt: str
    model: str = ""
    attachments: list[dict] = []
    # Accepted gracefully for backward compatibility with older clients
    mode: str | None = None
    agent_id: str | None = None


class EditMessagePayload(BaseModel):
    prompt: str


class ApprovalResponsePayload(BaseModel):
    run_id: str
    request_id: str
    execution_generation: int | str
    choice: str


def _undo_from_rowid(conn, task_id: str, min_rowid: int) -> None:
    """Mark messages from min_rowid onward as undone, clear hermes_response_id, and clamp compaction index."""
    conn.execute(
        "UPDATE messages SET undone = 1 WHERE task_id = ? AND rowid >= ?",
        (task_id, min_rowid),
    )
    remaining = conn.execute(
        "SELECT COUNT(*) AS cnt FROM messages WHERE task_id = ? AND undone = 0 AND role IN ('user', 'assistant')",
        (task_id,),
    ).fetchone()
    rem_cnt = int(remaining["cnt"] if remaining else 0)
    conn.execute(
        """
        UPDATE tasks
        SET hermes_response_id = '',
            compacted_up_to_idx = CASE WHEN compacted_up_to_idx > ? THEN ? ELSE compacted_up_to_idx END
        WHERE id = ?
        """,
        (rem_cnt, rem_cnt, task_id),
    )


class UpdateTaskPayload(BaseModel):
    archived: bool | None = None
    title: str | None = None
    project_id: str | None = None


class PreviewPayload(BaseModel):
    url: str = ""
    port: int | None = None


class GitCommitPayload(BaseModel):
    message: str


class GitCheckoutPayload(BaseModel):
    branch: str
    create: bool = False


def _derive_preview_url(payload: PreviewPayload) -> str:
    raw_url = (payload.url or "").strip().rstrip("/")
    if raw_url:
        if not (raw_url.startswith("http://") or raw_url.startswith("https://")):
            raise HTTPException(status_code=400, detail="Preview URL must start with http:// or https://")
        parsed = urlparse(raw_url)
        if not parsed.netloc:
            raise HTTPException(status_code=400, detail="Invalid preview URL")
        if not file_policy.is_private_or_loopback_url(raw_url):
            raise HTTPException(
                status_code=400,
                detail="Preview URL must target localhost, .local, or a private LAN IP",
            )
        return raw_url

    if payload.port is None or not (1 <= int(payload.port) <= 65535):
        raise HTTPException(status_code=400, detail="Provide a valid preview URL or port (1-65535)")

    settings = get_all_settings()
    hermes_url = (settings.get("hermes_url") or DEFAULT_HERMES_URL).strip()
    parsed = urlparse(hermes_url if "://" in hermes_url else f"http://{hermes_url}")
    scheme = parsed.scheme if parsed.scheme in ("http", "https") else "http"
    host = parsed.hostname or "127.0.0.1"
    derived = f"{scheme}://{host}:{int(payload.port)}"
    if not file_policy.is_private_or_loopback_url(derived):
        raise HTTPException(
            status_code=400,
            detail="Preview URL must target localhost, .local, or a private LAN IP",
        )
    return derived


@router.get("/projects")
def list_projects(user: dict = Depends(auth.get_current_user)):
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM projects WHERE user_id = ? ORDER BY created_at DESC", (user["id"],)
        ).fetchall()
    return [dict(r) for r in rows]


@router.post("/projects")
def create_project(payload: CreateProjectPayload, user: dict = Depends(auth.get_current_user)):
    proj_id = str(uuid.uuid4())
    safe_name = "".join(c for c in payload.name.strip() if c.isalnum() or c in "-_.").strip(".") or f"proj-{proj_id[:6]}"
    ws_path = PROJECTS_DIR / safe_name
    ws_path.mkdir(parents=True, exist_ok=True)
    if payload.repo_url.strip():
        subprocess.run(["git", "clone", payload.repo_url.strip(), str(ws_path)], capture_output=True)
    else:
        workspace.ensure_git_repo(str(ws_path))

    now = datetime.now(timezone.utc).isoformat()
    with get_db() as conn:
        conn.execute(
            "INSERT INTO projects (id, user_id, name, repo_url, workspace_path, branch, created_at) VALUES (?, ?, ?, ?, ?, 'main', ?)",
            (proj_id, user["id"], safe_name, payload.repo_url.strip(), str(ws_path), now),
        )
    return {"id": proj_id, "name": safe_name, "workspace_path": str(ws_path), "branch": "main", "shared_memory": ""}


@router.delete("/projects/{project_id}")
def delete_project(project_id: str, user: dict = Depends(auth.get_current_user)):
    with get_db() as conn:
        cur = conn.execute("DELETE FROM projects WHERE id = ? AND user_id = ?", (project_id, user["id"]))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Project not found")
    return {"ok": True}


@router.put("/projects/{project_id}/memory")
def update_project_memory(
    project_id: str,
    payload: ProjectMemoryPayload,
    user: dict = Depends(auth.get_current_user),
):
    with get_db() as conn:
        cur = conn.execute(
            "UPDATE projects SET shared_memory = ? WHERE id = ? AND user_id = ?",
            (payload.shared_memory, project_id, user["id"]),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Project not found")
    return {"ok": True, "id": project_id, "shared_memory": payload.shared_memory}


@router.post("/tasks/{task_id}/compact")
async def compact_task(
    task_id: str,
    payload: CompactPayload,
    user: dict = Depends(auth.get_current_user),
):
    with get_db() as conn:
        task = conn.execute(
            "SELECT * FROM tasks WHERE id = ? AND user_id = ?",
            (task_id, user["id"]),
        ).fetchone()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    try:
        return await agent.compact_task_context(
            user,
            dict(task),
            save_to_project=payload.save_to_project,
            sync_working_memory=True,
            is_auto=False,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@router.get("/tasks")
def list_tasks(user: dict = Depends(auth.get_current_user)):
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM tasks WHERE user_id = ? ORDER BY updated_at DESC", (user["id"],)
        ).fetchall()
    return [dict(r) for r in rows]


@router.post("/tasks")
def create_task(payload: CreateTaskPayload, user: dict = Depends(auth.get_current_user)):
    task_id = str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()
    ws_path = str(WORKSPACES_DIR / f"task-{task_id[:8]}")
    if payload.project_id:
        with get_db() as conn:
            prow = conn.execute(
                "SELECT workspace_path FROM projects WHERE id = ? AND user_id = ?",
                (payload.project_id, user["id"]),
            ).fetchone()
            if prow:
                ws_path = prow["workspace_path"]
    Path(ws_path).mkdir(parents=True, exist_ok=True)

    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO tasks (id, user_id, project_id, title, workspace_path, route_label, updated_at, created_at)
            VALUES (?, ?, ?, ?, ?, 'Hermes · Ready', ?, ?)
            """,
            (task_id, user["id"], payload.project_id, payload.title, ws_path, now, now),
        )
        row = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
    return dict(row)


@router.patch("/tasks/{task_id}")
def update_task(task_id: str, payload: UpdateTaskPayload, user: dict = Depends(auth.get_current_user)):
    with get_db() as conn:
        task = conn.execute("SELECT * FROM tasks WHERE id = ? AND user_id = ?", (task_id, user["id"])).fetchone()
        if not task:
            raise HTTPException(status_code=404, detail="Task not found")
        if payload.archived is not None:
            conn.execute("UPDATE tasks SET archived = ? WHERE id = ?", (1 if payload.archived else 0, task_id))
        if payload.title is not None and payload.title.strip():
            conn.execute("UPDATE tasks SET title = ? WHERE id = ?", (payload.title.strip(), task_id))
        if "project_id" in payload.model_fields_set:
            if payload.project_id:
                prow = conn.execute(
                    "SELECT workspace_path FROM projects WHERE id = ? AND user_id = ?",
                    (payload.project_id, user["id"]),
                ).fetchone()
                if not prow:
                    raise HTTPException(status_code=404, detail="Project not found")
                conn.execute(
                    "UPDATE tasks SET project_id = ?, workspace_path = ? WHERE id = ?",
                    (payload.project_id, prow["workspace_path"], task_id),
                )
            else:
                ws_path = str(WORKSPACES_DIR / f"task-{task_id[:8]}")
                Path(ws_path).mkdir(parents=True, exist_ok=True)
                conn.execute(
                    "UPDATE tasks SET project_id = NULL, workspace_path = ? WHERE id = ?",
                    (ws_path, task_id),
                )
        updated = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
    return dict(updated)


@router.delete("/tasks/{task_id}")
def delete_task(task_id: str, user: dict = Depends(auth.get_current_user)):
    with get_db() as conn:
        task = conn.execute(
            "SELECT project_id, workspace_path FROM tasks WHERE id = ? AND user_id = ?",
            (task_id, user["id"]),
        ).fetchone()
        if not task:
            raise HTTPException(status_code=404, detail="Task not found")
        conn.execute("DELETE FROM tasks WHERE id = ? AND user_id = ?", (task_id, user["id"]))

    if not task["project_id"] and task["workspace_path"]:
        ws = Path(task["workspace_path"]).resolve()
        ws_root = WORKSPACES_DIR.resolve()
        if ws_root in ws.parents and ws.exists():
            shutil.rmtree(ws, ignore_errors=True)
    return {"ok": True}


@router.get("/tasks/{task_id}")
def get_task_detail(task_id: str, user: dict = Depends(auth.get_current_user)):
    with get_db() as conn:
        task = conn.execute(
            "SELECT * FROM tasks WHERE id = ? AND user_id = ?", (task_id, user["id"])
        ).fetchone()
        if not task:
            raise HTTPException(status_code=404, detail="Task not found")
        msgs = conn.execute(
            "SELECT * FROM messages WHERE task_id = ? AND undone = 0 ORDER BY created_at ASC, rowid ASC",
            (task_id,),
        ).fetchall()

    return {
        "task": dict(task),
        "messages": [dict(m) for m in msgs],
        "running": run_manager.is_running(task_id),
    }


@router.put("/tasks/{task_id}/preview")
def set_task_preview(task_id: str, payload: PreviewPayload, user: dict = Depends(auth.get_current_user)):
    preview_url = _derive_preview_url(payload)
    with get_db() as conn:
        task = conn.execute("SELECT id FROM tasks WHERE id = ? AND user_id = ?", (task_id, user["id"])).fetchone()
        if not task:
            raise HTTPException(status_code=404, detail="Task not found")
        conn.execute(
            "UPDATE tasks SET preview_url = ?, updated_at = ? WHERE id = ?",
            (preview_url, datetime.now(timezone.utc).isoformat(), task_id),
        )
        updated = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
    return dict(updated)


@router.delete("/tasks/{task_id}/preview")
def clear_task_preview(task_id: str, user: dict = Depends(auth.get_current_user)):
    with get_db() as conn:
        task = conn.execute("SELECT id FROM tasks WHERE id = ? AND user_id = ?", (task_id, user["id"])).fetchone()
        if not task:
            raise HTTPException(status_code=404, detail="Task not found")
        conn.execute(
            "UPDATE tasks SET preview_url = '', updated_at = ? WHERE id = ?",
            (datetime.now(timezone.utc).isoformat(), task_id),
        )
        updated = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
    return dict(updated)


@router.post("/tasks/{task_id}/messages")
async def send_message(task_id: str, payload: SendMessagePayload, user: dict = Depends(auth.get_current_user)):
    with get_db() as conn:
        task = conn.execute(
            "SELECT * FROM tasks WHERE id = ? AND user_id = ?", (task_id, user["id"])
        ).fetchone()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    return await agent.run_turn(
        user=user,
        task=dict(task),
        user_prompt=payload.prompt,
        model=payload.model,
        attachments=payload.attachments,
    )


@router.post("/tasks/{task_id}/stream")
async def stream_message(task_id: str, payload: SendMessagePayload, user: dict = Depends(auth.get_current_user)):
    with get_db() as conn:
        task = conn.execute(
            "SELECT * FROM tasks WHERE id = ? AND user_id = ?", (task_id, user["id"])
        ).fetchone()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    task_dict = dict(task)

    run = run_manager.start_run(
        task_id=task_id,
        user=user,
        task_dict=task_dict,
        prompt=payload.prompt,
        model=payload.model,
        attachments=payload.attachments,
    )

    async def event_generator():
        async for ev in run_manager.subscribe(run):
            yield f"data: {json.dumps(ev)}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.post("/tasks/{task_id}/messages/{message_id}/edit")
async def edit_message_and_rerun(
    task_id: str,
    message_id: str,
    payload: EditMessagePayload,
    user: dict = Depends(auth.get_current_user),
):
    new_prompt = payload.prompt.strip()
    if not new_prompt:
        raise HTTPException(status_code=400, detail="Edited prompt cannot be empty")
    if run_manager.is_running(task_id):
        raise HTTPException(status_code=409, detail="Stop the current run before editing")

    with get_db() as conn:
        task = conn.execute(
            "SELECT * FROM tasks WHERE id = ? AND user_id = ?", (task_id, user["id"])
        ).fetchone()
        if not task:
            raise HTTPException(status_code=404, detail="Task not found")
        msg = conn.execute(
            "SELECT rowid, role, undone FROM messages WHERE id = ? AND task_id = ?",
            (message_id, task_id),
        ).fetchone()
        if not msg or msg["undone"] or msg["role"] != "user":
            raise HTTPException(status_code=404, detail="Editable user message not found")
        _undo_from_rowid(conn, task_id, int(msg["rowid"]))
        task = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
    task_dict = dict(task)

    run = run_manager.start_run(
        task_id=task_id,
        user=user,
        task_dict=task_dict,
        prompt=new_prompt,
        model="",
        attachments=None,
    )

    async def event_generator():
        async for ev in run_manager.subscribe(run):
            yield f"data: {json.dumps(ev)}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.post("/tasks/{task_id}/messages/{message_id}/regenerate")
async def regenerate_message(
    task_id: str,
    message_id: str,
    user: dict = Depends(auth.get_current_user),
):
    if run_manager.is_running(task_id):
        raise HTTPException(status_code=409, detail="Stop the current run before regenerating")

    with get_db() as conn:
        task = conn.execute(
            "SELECT * FROM tasks WHERE id = ? AND user_id = ?", (task_id, user["id"])
        ).fetchone()
        if not task:
            raise HTTPException(status_code=404, detail="Task not found")
        msg = conn.execute(
            "SELECT rowid, role, undone FROM messages WHERE id = ? AND task_id = ?",
            (message_id, task_id),
        ).fetchone()
        if not msg or msg["undone"] or msg["role"] != "assistant":
            raise HTTPException(status_code=404, detail="Assistant message not found")
        prev_user = conn.execute(
            """
            SELECT rowid, content FROM messages
            WHERE task_id = ? AND undone = 0 AND role = 'user' AND rowid < ?
            ORDER BY rowid DESC LIMIT 1
            """,
            (task_id, int(msg["rowid"])),
        ).fetchone()
        if not prev_user:
            raise HTTPException(status_code=400, detail="No preceding user prompt found to regenerate")
        prompt = str(prev_user["content"])
        _undo_from_rowid(conn, task_id, int(prev_user["rowid"]))
        task = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
    task_dict = dict(task)

    run = run_manager.start_run(
        task_id=task_id,
        user=user,
        task_dict=task_dict,
        prompt=prompt,
        model="",
        attachments=None,
    )

    async def event_generator():
        async for ev in run_manager.subscribe(run):
            yield f"data: {json.dumps(ev)}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.post("/tasks/{task_id}/messages/{message_id}/fork")
def fork_task_from_message(
    task_id: str,
    message_id: str,
    user: dict = Depends(auth.get_current_user),
):
    now = datetime.now(timezone.utc).isoformat()
    new_task_id = str(uuid.uuid4())
    with get_db() as conn:
        orig = conn.execute(
            "SELECT * FROM tasks WHERE id = ? AND user_id = ?", (task_id, user["id"])
        ).fetchone()
        if not orig:
            raise HTTPException(status_code=404, detail="Task not found")
        target = conn.execute(
            "SELECT rowid FROM messages WHERE id = ? AND task_id = ? AND undone = 0",
            (message_id, task_id),
        ).fetchone()
        if not target:
            raise HTTPException(status_code=404, detail="Message not found")

        msgs = conn.execute(
            """
            SELECT role, content, model_used, cost_usd, cached_pct, tool_logs_json, approval_json, git_sha, created_at
            FROM messages
            WHERE task_id = ? AND undone = 0 AND rowid <= ?
            ORDER BY rowid ASC
            """,
            (task_id, int(target["rowid"])),
        ).fetchall()

        branch_title = f"{orig['title']} (branch)"
        conn.execute(
            """
            INSERT INTO tasks (
                id, user_id, project_id, title, workspace_path, route_label,
                hermes_response_id, updated_at, created_at
            )
            VALUES (?, ?, ?, ?, ?, 'Hermes · Branched', '', ?, ?)
            """,
            (new_task_id, user["id"], orig["project_id"], branch_title, orig["workspace_path"], now, now),
        )
        for m in msgs:
            conn.execute(
                """
                INSERT INTO messages (
                    id, task_id, role, content, model_used, cost_usd, cached_pct,
                    tool_logs_json, approval_json, undone, git_sha, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
                """,
                (
                    str(uuid.uuid4()),
                    new_task_id,
                    m["role"],
                    m["content"],
                    m["model_used"],
                    m["cost_usd"],
                    m["cached_pct"],
                    m["tool_logs_json"],
                    m["approval_json"],
                    m["git_sha"],
                    m["created_at"],
                ),
            )
        new_task = conn.execute("SELECT * FROM tasks WHERE id = ?", (new_task_id,)).fetchone()
    return dict(new_task)


@router.get("/tasks/{task_id}/stream/attach")
async def attach_stream(task_id: str, user: dict = Depends(auth.get_current_user)):
    with get_db() as conn:
        task = conn.execute(
            "SELECT id FROM tasks WHERE id = ? AND user_id = ?", (task_id, user["id"])
        ).fetchone()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")

    run = run_manager.get_run(task_id)

    async def event_generator():
        if not run:
            yield f"data: {json.dumps({'type': 'done'})}\n\n"
            return
        async for ev in run_manager.subscribe(run):
            yield f"data: {json.dumps(ev)}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.post("/tasks/{task_id}/stop")
async def stop_task_stream(task_id: str, user: dict = Depends(auth.get_current_user)):
    with get_db() as conn:
        task = conn.execute(
            "SELECT id FROM tasks WHERE id = ? AND user_id = ?", (task_id, user["id"])
        ).fetchone()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    stopped = run_manager.stop_run(task_id)
    return {"ok": True, "stopped": stopped}


@router.post("/tasks/{task_id}/approval")
async def respond_to_approval(
    task_id: str,
    payload: ApprovalResponsePayload,
    user: dict = Depends(auth.get_current_user),
):
    """Answer a pending Hermes approval prompt verbatim. Strictly requires authenticated Loom session."""
    with get_db() as conn:
        task = conn.execute(
            "SELECT id FROM tasks WHERE id = ? AND user_id = ?", (task_id, user["id"])
        ).fetchone()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")

    result = await hermes.submit_approval(
        run_id=payload.run_id,
        request_id=payload.request_id,
        execution_generation=payload.execution_generation,
        choice=payload.choice,
    )
    run_manager.notify_approval_responded(task_id, result)
    return result


@router.post("/tasks/{task_id}/upload")
async def upload_file(task_id: str, file: UploadFile = File(...), user: dict = Depends(auth.get_current_user)):
    with get_db() as conn:
        task = conn.execute("SELECT workspace_path FROM tasks WHERE id = ? AND user_id = ?", (task_id, user["id"])).fetchone()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    safe_name = Path(file.filename or "upload.bin").name
    raw_bytes = await file.read()
    dest = Path(task["workspace_path"]) / safe_name
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(raw_bytes)

    ext = dest.suffix.lower()
    is_image = ext in {".png", ".jpg", ".jpeg", ".webp", ".gif"}
    media_url = None
    if is_image:
        media_name = f"att-{uuid.uuid4().hex[:8]}-{safe_name}"
        (MEDIA_DIR / media_name).write_bytes(raw_bytes)
        media_url = f"/api/media/{media_name}"

    return {
        "ok": True,
        "filename": safe_name,
        "kind": "image" if is_image else "document",
        "media_url": media_url,
        "size_bytes": len(raw_bytes),
    }


@router.get("/tasks/{task_id}/files")
def list_task_files(task_id: str, user: dict = Depends(auth.get_current_user)):
    with get_db() as conn:
        task = conn.execute("SELECT workspace_path FROM tasks WHERE id = ? AND user_id = ?", (task_id, user["id"])).fetchone()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    ws = Path(task["workspace_path"])
    if not ws.exists():
        return []
    files = []
    for p in sorted(ws.rglob("*")):
        if not p.is_file():
            continue
        rel = p.relative_to(ws)
        if ".git" in rel.parts or "node_modules" in rel.parts:
            continue
        files.append({"path": rel.as_posix(), "size": p.stat().st_size})
        if len(files) >= 150:
            break
    return files


@router.get("/tasks/{task_id}/file")
def read_task_file(task_id: str, path: str, user: dict = Depends(auth.get_current_user)):
    with get_db() as conn:
        task = conn.execute("SELECT workspace_path FROM tasks WHERE id = ? AND user_id = ?", (task_id, user["id"])).fetchone()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    try:
        target = workspace._safe_path(task["workspace_path"], path)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="File not found")
    content = target.read_text(encoding="utf-8", errors="replace")[:100000]
    return {"path": path, "content": content}


@router.get("/tasks/{task_id}/git")
def get_task_git(task_id: str, user: dict = Depends(auth.get_current_user)):
    with get_db() as conn:
        task = conn.execute("SELECT workspace_path FROM tasks WHERE id = ? AND user_id = ?", (task_id, user["id"])).fetchone()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    return workspace.git_status_summary(task["workspace_path"])


@router.post("/tasks/{task_id}/git/commit")
def commit_task_git(task_id: str, payload: GitCommitPayload, user: dict = Depends(auth.get_current_user)):
    with get_db() as conn:
        task = conn.execute("SELECT workspace_path FROM tasks WHERE id = ? AND user_id = ?", (task_id, user["id"])).fetchone()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    if not payload.message.strip():
        raise HTTPException(status_code=400, detail="Commit message is required")
    res = workspace.git_commit(task["workspace_path"], payload.message)
    if not res["ok"]:
        raise HTTPException(status_code=400, detail=res["output"] or "Git commit failed")
    return res


@router.post("/tasks/{task_id}/git/checkout")
def checkout_task_git(task_id: str, payload: GitCheckoutPayload, user: dict = Depends(auth.get_current_user)):
    with get_db() as conn:
        task = conn.execute(
            "SELECT workspace_path, project_id FROM tasks WHERE id = ? AND user_id = ?",
            (task_id, user["id"]),
        ).fetchone()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    res = workspace.git_checkout(task["workspace_path"], payload.branch, create=payload.create)
    if not res["ok"]:
        raise HTTPException(status_code=400, detail=res["output"] or "Git checkout failed")
    if task["project_id"]:
        with get_db() as conn:
            conn.execute("UPDATE projects SET branch = ? WHERE id = ? AND user_id = ?", (payload.branch.strip(), task["project_id"], user["id"]))
    return res


@router.get("/search")
def search_chats(q: str = "", user: dict = Depends(auth.get_current_user)):
    """Search across the user's task titles and message contents."""
    clean = q.strip()
    if len(clean) < 2:
        return []
    like = f"%{clean.lower()}%"
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT m.task_id, t.title AS task_title, m.content, m.created_at
            FROM messages m
            JOIN tasks t ON t.id = m.task_id
            WHERE t.user_id = ? AND m.undone = 0 AND (lower(m.content) LIKE ? OR lower(t.title) LIKE ?)
            ORDER BY m.created_at DESC
            LIMIT 15
            """,
            (user["id"], like, like),
        ).fetchall()
    return [
        {
            "task_id": r["task_id"],
            "task_title": r["task_title"],
            "snippet": r["content"][:110].replace("\n", " "),
            "created_at": r["created_at"],
        }
        for r in rows
    ]
