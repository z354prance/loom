"""Memory bank & user profile routes."""

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .. import auth
from ..db import get_db
from ..services import memory

router = APIRouter(prefix="/api", tags=["memory"])


class CreateMemoryPayload(BaseModel):
    category: str = "fact"
    content: str
    project_id: str | None = None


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


@router.delete("/memories/{memory_id}")
def remove_memory(memory_id: str, user: dict = Depends(auth.get_current_user)):
    if not memory.delete_memory(user["id"], memory_id):
        raise HTTPException(status_code=404, detail="Memory not found")
    return {"ok": True}


@router.put("/profile")
def update_profile(payload: ProfilePayload, user: dict = Depends(auth.get_current_user)):
    with get_db() as conn:
        conn.execute("UPDATE users SET user_profile = ? WHERE id = ?", (payload.user_profile.strip(), user["id"]))
    return {"ok": True}
