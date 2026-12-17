"""Authentication routes: status, first-run setup, login, logout."""

from fastapi import APIRouter, Cookie, Depends, HTTPException, Response, status
from pydantic import BaseModel

from .. import auth
from ..config import SESSION_COOKIE_NAME
from ..db import get_db

router = APIRouter(prefix="/api/auth", tags=["auth"])


class AuthPayload(BaseModel):
    username: str
    password: str


@router.get("/status")
def auth_status(loom_session: str | None = Cookie(default=None)):
    needs_setup = not auth.has_any_user()
    if needs_setup:
        return {"needs_setup": True, "authenticated": False, "user": None}
    try:
        user = auth.get_current_user(loom_session)
        return {"needs_setup": False, "authenticated": True, "user": user}
    except HTTPException:
        return {"needs_setup": False, "authenticated": False, "user": None}


@router.post("/setup")
def setup_admin(payload: AuthPayload, response: Response):
    if auth.has_any_user():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Admin already configured")
    if len(payload.password) < 6:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Password must be at least 6 characters")
    user = auth.create_user(payload.username, payload.password, role="admin")
    auth.create_session(user["id"], response)
    return {"ok": True, "user": user}


@router.post("/login")
def login(payload: AuthPayload, response: Response):
    user = auth.authenticate_user(payload.username, payload.password)
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid username or password")
    auth.create_session(user["id"], response)
    return {"ok": True, "user": user}


@router.post("/logout")
def logout(response: Response, loom_session: str | None = Cookie(default=None)):
    auth.delete_session(loom_session, response)
    return {"ok": True}


@router.get("/me")
def me(user: dict = Depends(auth.get_current_user)):
    return user


class CreateUserPayload(BaseModel):
    username: str
    password: str
    role: str = "user"


def _require_admin(user: dict) -> None:
    if user.get("role") != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin access required")


@router.get("/users")
def list_users(user: dict = Depends(auth.get_current_user)):
    _require_admin(user)
    with get_db() as conn:
        rows = conn.execute("SELECT id, username, role, created_at FROM users ORDER BY created_at ASC").fetchall()
    return [dict(r) for r in rows]


@router.post("/users")
def create_user_admin(payload: CreateUserPayload, user: dict = Depends(auth.get_current_user)):
    _require_admin(user)
    if len(payload.password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")
    if payload.role not in ("admin", "user"):
        raise HTTPException(status_code=400, detail="Invalid role")
    try:
        return auth.create_user(payload.username, payload.password, role=payload.role)
    except Exception:
        raise HTTPException(status_code=400, detail="Username already exists")


@router.delete("/users/{user_id}")
def delete_user_admin(user_id: str, user: dict = Depends(auth.get_current_user)):
    _require_admin(user)
    if user_id == user["id"]:
        raise HTTPException(status_code=400, detail="Cannot delete your own active account")
    with get_db() as conn:
        cur = conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="User not found")
    return {"ok": True}
