"""Memory bank & user profile routes."""

import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .. import auth
from ..db import get_db
from ..providers import local_m4
from ..services import memory

router = APIRouter(prefix="/api", tags=["memory"])


class CreateMemoryPayload(BaseModel):
    category: str = "fact"
    content: str
    project_id: str | None = None


class UpdateMemoryPayload(BaseModel):
    category: str = "fact"
    content: str


class ProfilePayload(BaseModel):
    user_profile: str


@router.get("/memories")
def get_memories(project_id: str | None = None, user: dict = Depends(auth.get_current_user)):
    return memory.list_memories(user["id"], project_id=project_id)


@router.post("/memories")
async def add_memory(payload: CreateMemoryPayload, user: dict = Depends(auth.get_current_user)):
    return await memory.save_memory(
        user_id=user["id"],
        category=payload.category,
        content=payload.content,
        project_id=payload.project_id,
    )


@router.patch("/memories/{memory_id}")
async def edit_memory(memory_id: str, payload: UpdateMemoryPayload, user: dict = Depends(auth.get_current_user)):
    clean = payload.content.strip()
    if not clean:
        raise HTTPException(status_code=400, detail="Content cannot be empty")
    emb = await local_m4.get_embedding(clean)
    now = datetime.now(timezone.utc).isoformat()
    with get_db() as conn:
        cur = conn.execute(
            """
            UPDATE memories
            SET category = ?, content = ?, embedding_json = ?, last_used_at = ?
            WHERE id = ? AND user_id = ?
            """,
            (payload.category, clean, json.dumps(emb), now, memory_id, user["id"]),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Memory not found")
    return {"ok": True, "id": memory_id, "category": payload.category, "content": clean}


@router.delete("/memories/{memory_id}")
def remove_memory(memory_id: str, user: dict = Depends(auth.get_current_user)):
    if not memory.delete_memory(user["id"], memory_id):
        raise HTTPException(status_code=404, detail="Memory not found")
    return {"ok": True}


@router.get("/profile")
def get_profile(user: dict = Depends(auth.get_current_user)):
    return {"user_profile": user.get("user_profile", "")}


@router.put("/profile")
def update_profile(payload: ProfilePayload, user: dict = Depends(auth.get_current_user)):
    with get_db() as conn:
        conn.execute("UPDATE users SET user_profile = ? WHERE id = ?", (payload.user_profile.strip(), user["id"]))
    return {"ok": True}
