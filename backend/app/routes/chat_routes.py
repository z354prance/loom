"""Projects, Tasks, Chat turns, Approvals, Undo, Escalation, and X-Ray compaction routes."""

import json
import shutil
import subprocess
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from .. import auth
from ..config import MEDIA_DIR, PROJECTS_DIR, WORKSPACES_DIR
from ..db import get_all_settings, get_db
from ..services import agent, context, memory
from ..tools import workspace

router = APIRouter(prefix="/api", tags=["chat"])


class CreateProjectPayload(BaseModel):
    name: str
    repo_url: str = ""


class CreateTaskPayload(BaseModel):
    title: str = "New Task"
    project_id: str | None = None


class SendMessagePayload(BaseModel):
    prompt: str
    mode: str = "auto"
    attachments: list[dict] = []
    agent_id: str | None = None


class ApprovalPayload(BaseModel):
    approve: bool


class UpdateSummaryPayload(BaseModel):
    summary: str


class UpdateTaskPayload(BaseModel):
    archived: bool | None = None
    title: str | None = None
    project_id: str | None = None


class UpdateProjectPayload(BaseModel):
    shared_memory: str = ""


class GitCommitPayload(BaseModel):
    message: str


class GitCheckoutPayload(BaseModel):
    branch: str
    create: bool = False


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


@router.patch("/projects/{project_id}")
def update_project(project_id: str, payload: UpdateProjectPayload, user: dict = Depends(auth.get_current_user)):
    with get_db() as conn:
        prow = conn.execute("SELECT * FROM projects WHERE id = ? AND user_id = ?", (project_id, user["id"])).fetchone()
        if not prow:
            raise HTTPException(status_code=404, detail="Project not found")
        conn.execute(
            "UPDATE projects SET shared_memory = ? WHERE id = ? AND user_id = ?",
            (payload.shared_memory.strip()[:1500], project_id, user["id"]),
        )
        updated = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
    return dict(updated)


@router.post("/projects/{project_id}/sync-memory")
async def sync_project_memory(project_id: str, user: dict = Depends(auth.get_current_user)):
    with get_db() as conn:
        prow = conn.execute("SELECT id FROM projects WHERE id = ? AND user_id = ?", (project_id, user["id"])).fetchone()
        if not prow:
            raise HTTPException(status_code=404, detail="Project not found")
    await memory.synthesize_project_memory(user["id"], project_id)
    with get_db() as conn:
        updated = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
    return dict(updated)


@router.delete("/projects/{project_id}")
def delete_project(project_id: str, user: dict = Depends(auth.get_current_user)):
    with get_db() as conn:
        cur = conn.execute("DELETE FROM projects WHERE id = ? AND user_id = ?", (project_id, user["id"]))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Project not found")
    return {"ok": True}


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
            INSERT INTO tasks (id, user_id, project_id, title, workspace_path, updated_at, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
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
async def get_task_detail(task_id: str, user: dict = Depends(auth.get_current_user)):
    with get_db() as conn:
        task = conn.execute(
            "SELECT * FROM tasks WHERE id = ? AND user_id = ?", (task_id, user["id"])
        ).fetchone()
        if not task:
            raise HTTPException(status_code=404, detail="Task not found")
        msgs = conn.execute(
            "SELECT * FROM messages WHERE task_id = ? ORDER BY created_at ASC", (task_id,)
        ).fetchall()

    task_dict = dict(task)
    ctx = await context.assemble_context(user=user, task=task_dict, latest_user_prompt="")
    return {
        "task": task_dict,
        "messages": [dict(m) for m in msgs],
        "xray": {
            "tokens": ctx["tokens"],
            "memories": ctx["memories"],
            "summary": task_dict["compacted_summary"],
        },
    }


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
        mode=payload.mode,
        attachments=payload.attachments,
        agent_id=payload.agent_id,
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

    async def event_generator():
        try:
            async for ev in agent.run_turn_stream(
                user=user,
                task=task_dict,
                user_prompt=payload.prompt,
                mode=payload.mode,
                attachments=payload.attachments,
                agent_id=payload.agent_id,
            ):
                yield f"data: {json.dumps(ev)}\n\n"
        except Exception as exc:
            yield f"data: {json.dumps({'type': 'error', 'message': str(exc)})}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.post("/tasks/{task_id}/messages/{msg_id}/escalate")
async def escalate_message(task_id: str, msg_id: str, user: dict = Depends(auth.get_current_user)):
    with get_db() as conn:
        task = conn.execute("SELECT * FROM tasks WHERE id = ? AND user_id = ?", (task_id, user["id"])).fetchone()
        msgs = conn.execute(
            "SELECT * FROM messages WHERE task_id = ? ORDER BY created_at ASC", (task_id,)
        ).fetchall()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    # Find the preceding user message
    last_user_prompt = ""
    for m in msgs:
        if m["id"] == msg_id:
            break
        if m["role"] == "user":
            last_user_prompt = m["content"]
    if not last_user_prompt:
        raise HTTPException(status_code=400, detail="No user prompt found to escalate")
    return await agent.run_turn(
        user=user,
        task=dict(task),
        user_prompt=last_user_prompt,
        mode="frontier",
        save_user_message=False,
    )


@router.post("/tasks/{task_id}/messages/{msg_id}/undo")
def undo_message(task_id: str, msg_id: str, user: dict = Depends(auth.get_current_user)):
    with get_db() as conn:
        task = conn.execute("SELECT * FROM tasks WHERE id = ? AND user_id = ?", (task_id, user["id"])).fetchone()
        msg = conn.execute("SELECT * FROM messages WHERE id = ? AND task_id = ?", (msg_id, task_id)).fetchone()
        if not task or not msg:
            raise HTTPException(status_code=404, detail="Message not found")
        reverted = workspace.git_undo(task["workspace_path"], msg["git_sha"])
        conn.execute("UPDATE messages SET undone = 1 WHERE id = ?", (msg_id,))
    return {"ok": True, "git_reverted": reverted}


@router.post("/tasks/{task_id}/messages/{msg_id}/fork")
def fork_message(task_id: str, msg_id: str, user: dict = Depends(auth.get_current_user)):
    """Branch a conversation into a new task up through the selected message."""
    with get_db() as conn:
        task = conn.execute("SELECT * FROM tasks WHERE id = ? AND user_id = ?", (task_id, user["id"])).fetchone()
        if not task:
            raise HTTPException(status_code=404, detail="Task not found")
        msgs = conn.execute(
            "SELECT * FROM messages WHERE task_id = ? ORDER BY created_at ASC", (task_id,)
        ).fetchall()

        kept = []
        found = False
        for m in msgs:
            kept.append(m)
            if m["id"] == msg_id:
                found = True
                break
        if not found:
            raise HTTPException(status_code=404, detail="Message not found")

        new_task_id = str(uuid.uuid4())
        now = datetime.now(timezone.utc).isoformat()
        ws_path = task["workspace_path"]
        if not task["project_id"]:
            ws_path = str(WORKSPACES_DIR / f"fork-{new_task_id[:8]}")
            Path(ws_path).mkdir(parents=True, exist_ok=True)

        conn.execute(
            """
            INSERT INTO tasks (
                id, user_id, project_id, title, workspace_path,
                compacted_summary, canvas_json, updated_at, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                new_task_id,
                user["id"],
                task["project_id"],
                f"{task['title']} (Fork)",
                ws_path,
                task["compacted_summary"],
                task["canvas_json"],
                now,
                now,
            ),
        )
        for m in kept:
            conn.execute(
                """
                INSERT INTO messages (
                    id, task_id, role, content, model_used, cost_usd,
                    cached_pct, tool_logs_json, approval_json, git_sha, undone, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    str(uuid.uuid4()),
                    new_task_id,
                    m["role"],
                    m["content"],
                    m["model_used"],
                    0.0,
                    m["cached_pct"],
                    m["tool_logs_json"],
                    m["approval_json"],
                    m["git_sha"],
                    m["undone"],
                    m["created_at"],
                ),
            )
        new_row = conn.execute("SELECT * FROM tasks WHERE id = ?", (new_task_id,)).fetchone()
    return dict(new_row)


@router.post("/tasks/{task_id}/messages/{msg_id}/approval")
def resolve_approval(task_id: str, msg_id: str, payload: ApprovalPayload, user: dict = Depends(auth.get_current_user)):
    with get_db() as conn:
        task = conn.execute("SELECT * FROM tasks WHERE id = ? AND user_id = ?", (task_id, user["id"])).fetchone()
        msg = conn.execute("SELECT * FROM messages WHERE id = ? AND task_id = ?", (msg_id, task_id)).fetchone()
        if not task or not msg or not msg["approval_json"]:
            raise HTTPException(status_code=404, detail="Approval not found")
        approval = json.loads(msg["approval_json"])
        if payload.approve:
            settings = get_all_settings()
            res = workspace.run_command(task["workspace_path"], approval["command"], settings.get("github_token", ""))
            approval["status"] = "approved"
            approval["output"] = res["output"]
        else:
            approval["status"] = "cancelled"
        conn.execute("UPDATE messages SET approval_json = ? WHERE id = ?", (json.dumps(approval), msg_id))
    return {"ok": True, "approval": approval}


@router.post("/tasks/{task_id}/compact")
async def compact_task(task_id: str, user: dict = Depends(auth.get_current_user)):
    with get_db() as conn:
        task = conn.execute("SELECT id FROM tasks WHERE id = ? AND user_id = ?", (task_id, user["id"])).fetchone()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    return await context.compact_task_history(task_id, force=True)


@router.put("/tasks/{task_id}/summary")
def update_summary(task_id: str, payload: UpdateSummaryPayload, user: dict = Depends(auth.get_current_user)):
    with get_db() as conn:
        cur = conn.execute(
            "UPDATE tasks SET compacted_summary = ? WHERE id = ? AND user_id = ?",
            (payload.summary, task_id, user["id"]),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Task not found")
    return {"ok": True}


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
