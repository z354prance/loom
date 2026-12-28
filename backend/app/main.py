"""Thin-Loom FastAPI entrypoint: auth, Hermes proxy API, media serving, /preview proxy, and SPA static files."""

import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timezone
import ipaddress
from urllib.parse import urlparse

import httpx
from fastapi import Depends, FastAPI, Request, Response
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import auth
from .config import HERMES_DATA_DIR, MEDIA_DIR, STATIC_DIR, ensure_directories
from .db import get_all_settings, get_db, init_db
from .providers import openrouter
from .routes import artifact_routes, auth_routes, chat_routes, knowledge_routes, system_routes
from .services import scheduler

ALLOWED_HERMES_MEDIA_EXTS = {
    ".png",
    ".jpg",
    ".jpeg",
    ".webp",
    ".gif",
    ".svg",
    ".mp4",
    ".webm",
    ".mp3",
    ".wav",
}


async def _nightly_catalog_loop() -> None:
    """Silently sync OpenRouter model pricing catalog on startup if stale (>24h) and every 24h."""
    while True:
        try:
            settings = get_all_settings()
            last_sync = settings.get("last_catalog_sync")
            stale = True
            if last_sync:
                try:
                    dt = datetime.fromisoformat(last_sync)
                    stale = (datetime.now(timezone.utc) - dt).total_seconds() > 86400
                except Exception:
                    stale = True
            if stale:
                await openrouter.sync_model_catalog()
        except Exception:
            pass
        await asyncio.sleep(86400)


@asynccontextmanager
async def lifespan(app: FastAPI):
    ensure_directories()
    init_db()
    bg_task = asyncio.create_task(_nightly_catalog_loop())
    sched_task = asyncio.create_task(scheduler.scheduler_loop())
    try:
        yield
    finally:
        bg_task.cancel()
        sched_task.cancel()


app = FastAPI(title="Loom", version="2.0.0-thin", lifespan=lifespan)

_CSRF_EXEMPT_PATHS = {"/api/auth/login", "/api/auth/setup"}


@app.middleware("http")
async def csrf_protection_middleware(request: Request, call_next):
    """Require X-Requested-With: Loom (or same-origin Origin header) on cookie-authenticated mutating /api/* calls."""
    if request.method in {"POST", "PUT", "PATCH", "DELETE"}:
        path = request.url.path
        if path.startswith("/api/") and path not in _CSRF_EXEMPT_PATHS:
            auth_hdr = request.headers.get("authorization", "")
            has_cookie = bool(request.cookies.get("loom_session"))
            if has_cookie and not auth_hdr.lower().startswith("bearer "):
                xrw = request.headers.get("x-requested-with", "")
                origin = request.headers.get("origin", "")
                host = request.headers.get("host", "")
                same_origin = bool(origin and host and urlparse(origin).netloc.lower() == host.lower())
                if xrw != "Loom" and not same_origin:
                    return JSONResponse({"detail": "CSRF validation failed"}, status_code=403)
    return await call_next(request)


def _is_private_or_loopback_url(url: str) -> bool:
    """Allow only http(s) URLs targeting localhost, .local, loopback, or RFC1918 private IPs (never 169.254/16 or public hosts)."""
    try:
        parsed = urlparse(url)
    except Exception:
        return False
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        return False
    host = parsed.hostname.lower().strip("[]")
    if host == "localhost" or host.endswith(".local"):
        return True
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return False
    if ip.is_link_local or ip.is_multicast or ip.is_unspecified:
        return False
    return bool(ip.is_loopback or ip.is_private)

app.include_router(artifact_routes.router)
app.include_router(auth_routes.router)
app.include_router(chat_routes.router)
app.include_router(knowledge_routes.router)
app.include_router(system_routes.router)


@app.get("/api/media/{filename}")
def serve_media(filename: str, user: dict = Depends(auth.get_current_user)):
    target = (MEDIA_DIR / filename).resolve()
    if target.parent != MEDIA_DIR.resolve() or not target.exists():
        return JSONResponse({"detail": "Not found"}, status_code=404)
    return FileResponse(str(target))


@app.get("/api/hermes-media/{rel_path:path}")
def serve_hermes_media(rel_path: str, user: dict = Depends(auth.get_current_user)):
    """Serve read-only media files emitted by Hermes under MEDIA:/opt/data/..."""
    base = HERMES_DATA_DIR.resolve()
    target = (base / rel_path.lstrip("/")).resolve()
    if (
        base not in target.parents
        or target.suffix.lower() not in ALLOWED_HERMES_MEDIA_EXTS
        or not target.is_file()
    ):
        return JSONResponse({"detail": "Not found"}, status_code=404)
    return FileResponse(str(target))


async def _proxy_task_preview(task_id: str, path: str, request: Request, user: dict) -> Response:
    with get_db() as conn:
        row = conn.execute(
            "SELECT preview_url FROM tasks WHERE id = ? AND user_id = ?",
            (task_id, user["id"]),
        ).fetchone()
    if not row or not (row["preview_url"] or "").strip():
        return JSONResponse({"detail": "No active preview server for this task"}, status_code=404)

    upstream = row["preview_url"].strip().rstrip("/")
    if not _is_private_or_loopback_url(upstream):
        return JSONResponse(
            {"detail": "Preview upstream must be localhost, .local, or a private LAN IP"},
            status_code=400,
        )

    clean_path = path.lstrip("/")
    target_url = f"{upstream}/{clean_path}" if clean_path else f"{upstream}/"

    safe_headers = {
        k: v
        for k, v in request.headers.items()
        if k.lower() not in {"host", "cookie", "content-length"}
    }

    try:
        async with httpx.AsyncClient(timeout=20.0, follow_redirects=True) as client:
            resp = await client.request(
                method=request.method,
                url=target_url,
                params=request.query_params,
                headers=safe_headers,
                content=await request.body(),
            )
    except Exception as exc:
        return JSONResponse({"detail": f"Preview upstream unreachable: {exc}"}, status_code=502)

    return Response(
        content=resp.content,
        status_code=resp.status_code,
        media_type=resp.headers.get("content-type"),
    )


@app.api_route("/preview/{task_id}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"])
async def preview_proxy_root(task_id: str, request: Request, user: dict = Depends(auth.get_current_user)):
    """Authenticated proxy for live dev server root configured on a task."""
    return await _proxy_task_preview(task_id, "", request, user)


@app.api_route("/preview/{task_id}/{path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"])
async def preview_proxy(task_id: str, path: str, request: Request, user: dict = Depends(auth.get_current_user)):
    """Authenticated proxy for live dev servers configured on a task."""
    return await _proxy_task_preview(task_id, path, request, user)


if STATIC_DIR.exists():
    assets_dir = STATIC_DIR / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        candidate = STATIC_DIR / full_path
        if full_path and candidate.exists() and candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(STATIC_DIR / "index.html"))
