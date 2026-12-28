"""Built-in authentication using stdlib scrypt + HttpOnly session cookies."""

import hashlib
import hmac
import os
import secrets
import time
import uuid
from datetime import datetime, timezone

from fastapi import Cookie, HTTPException, Request, Response, status

from .config import SESSION_COOKIE_NAME, SESSION_TTL_SECONDS
from .db import get_all_settings, get_db


def _hash_password(password: str, salt: bytes | None = None) -> str:
    salt = salt or secrets.token_bytes(16)
    derived = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1)
    return f"{salt.hex()}:{derived.hex()}"


def _verify_password(password: str, stored: str) -> bool:
    try:
        salt_hex, hash_hex = stored.split(":", 1)
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(hash_hex)
        actual = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1)
        return hmac.compare_digest(actual, expected)
    except Exception:
        return False


def has_any_user() -> bool:
    """Return True if at least one user account has been created."""
    with get_db() as conn:
        row = conn.execute("SELECT COUNT(*) AS cnt FROM users").fetchone()
        return bool(row and row["cnt"] > 0)


def create_user(username: str, password: str, role: str = "admin") -> dict:
    """Create a new user account and return public user fields."""
    user_id = str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()
    pw_hash = _hash_password(password)
    with get_db() as conn:
        conn.execute(
            "INSERT INTO users (id, username, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)",
            (user_id, username.strip(), pw_hash, role, now),
        )
    return {"id": user_id, "username": username.strip(), "role": role}


def authenticate_user(username: str, password: str) -> dict | None:
    """Verify credentials and return user dict or None."""
    with get_db() as conn:
        row = conn.execute(
            "SELECT id, username, password_hash, role FROM users WHERE username = ?",
            (username.strip(),),
        ).fetchone()
    if not row or not _verify_password(password, row["password_hash"]):
        return None
    return {"id": row["id"], "username": row["username"], "role": row["role"]}


def create_session(user_id: str, response: Response) -> str:
    """Create a persistent session token and set HttpOnly cookie."""
    token = secrets.token_urlsafe(32)
    expires_at = time.time() + SESSION_TTL_SECONDS
    with get_db() as conn:
        conn.execute(
            "INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)",
            (token, user_id, expires_at),
        )
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        max_age=SESSION_TTL_SECONDS,
    )
    return token


def delete_session(token: str | None, response: Response) -> None:
    """Revoke session token and clear cookie."""
    if token:
        with get_db() as conn:
            conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
    response.delete_cookie(SESSION_COOKIE_NAME)


def get_current_user(loom_session: str | None = Cookie(default=None)) -> dict:
    """FastAPI dependency returning authenticated user or raising 401."""
    if not loom_session:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")
    with get_db() as conn:
        row = conn.execute(
            """
            SELECT u.id, u.username, u.role, u.user_profile, s.expires_at
            FROM sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token = ?
            """,
            (loom_session,),
        ).fetchone()
        if not row or row["expires_at"] < time.time():
            if row:
                conn.execute("DELETE FROM sessions WHERE token = ?", (loom_session,))
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired")
    return {
        "id": row["id"],
        "username": row["username"],
        "role": row["role"],
        "user_profile": row["user_profile"],
    }


def get_current_user_or_agent(
    request: Request,
    loom_session: str | None = Cookie(default=None),
) -> dict:
    """Accept either a valid loom_session cookie or a Bearer token (LOOM_ARTIFACT_TOKEN / hermes_api_key)."""
    if loom_session:
        return get_current_user(loom_session)

    auth_hdr = request.headers.get("authorization", "")
    if auth_hdr.lower().startswith("bearer "):
        provided = auth_hdr[7:].strip()
        if provided:
            env_token = os.getenv("LOOM_ARTIFACT_TOKEN", "").strip()
            cfg_token = str(get_all_settings().get("hermes_api_key") or "").strip()
            valid = (env_token and hmac.compare_digest(provided, env_token)) or (
                cfg_token and hmac.compare_digest(provided, cfg_token)
            )
            if valid:
                with get_db() as conn:
                    row = conn.execute(
                        "SELECT id, username, role, user_profile FROM users WHERE role = 'admin' ORDER BY created_at ASC LIMIT 1"
                    ).fetchone()
                    if not row:
                        row = conn.execute(
                            "SELECT id, username, role, user_profile FROM users ORDER BY created_at ASC LIMIT 1"
                        ).fetchone()
                if row:
                    return {
                        "id": row["id"],
                        "username": row["username"],
                        "role": row["role"],
                        "user_profile": row["user_profile"],
                    }
                return {"id": "agent", "username": "hermes", "role": "admin", "user_profile": ""}

    raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")
