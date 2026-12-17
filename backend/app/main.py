"""Loom FastAPI application entrypoint: API routes, media serving, /preview proxy, and SPA static files."""

import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timezone

import httpx
from fastapi import FastAPI, Request, Response
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .config import MEDIA_DIR, STATIC_DIR, ensure_directories
from .db import get_all_settings, init_db
from .providers import openrouter
from .routes import auth_routes, chat_routes, memory_routes, system_routes
from .services import scheduler
from .tools.media import ACTIVE_PREVIEW_PORTS


async def _nightly_catalog_loop() -> None:
    """Silently sync OpenRouter model catalog on startup if stale (>24h) and every 24h."""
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


app = FastAPI(title="Loom", version="1.0.0", lifespan=lifespan)

app.include_router(auth_routes.router)
app.include_router(chat_routes.router)
app.include_router(memory_routes.router)
app.include_router(system_routes.router)


@app.get("/api/media/{filename}")
def serve_media(filename: str):
    target = (MEDIA_DIR / filename).resolve()
    if target.parent != MEDIA_DIR.resolve() or not target.exists():
        return JSONResponse({"detail": "Not found"}, status_code=404)
    return FileResponse(str(target))


@app.api_route("/preview/{task_id}/{path:path}", methods=["GET", "POST", "PUT", "DELETE"])
async def preview_proxy(task_id: str, path: str, request: Request):
    """Internal proxy for live dev servers started inside task workspaces."""
    port = ACTIVE_PREVIEW_PORTS.get(task_id)
    if not port:
        return JSONResponse({"detail": "No active preview server for this task"}, status_code=404)
    target_url = f"http://127.0.0.1:{port}/{path}"
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.request(
            method=request.method,
            url=target_url,
            params=request.query_params,
            content=await request.body(),
        )
    return Response(content=resp.content, status_code=resp.status_code, media_type=resp.headers.get("content-type"))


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
