"""Thin Hermes Agent turn proxy: streams :8642/v1 and records spend in SQLite."""

import asyncio
import base64
import json
import re
import shutil
import uuid
import zipfile
from collections.abc import AsyncIterator
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from pypdf import PdfReader

from ..config import (
    DEFAULT_AUTO_COMPACT_TOKENS,
    DEFAULT_OBSIDIAN_VAULT_PATH,
    HERMES_DATA_DIR,
)
from ..db import get_all_settings, get_db
from ..providers import hermes, openrouter

MAX_HISTORY_MESSAGES = 40
MAX_DOC_CHARS = 16000
MAX_INLINE_IMAGES = 3
MAX_INLINE_IMAGE_BYTES = 3_000_000
MAX_ZIP_FILES = 200
MAX_ZIP_BYTES = 150_000_000
_compacting_tasks: set[str] = set()

IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif"}
TEXT_EXTS = {
    ".txt", ".md", ".csv", ".tsv", ".json", ".yaml", ".yml", ".xml",
    ".html", ".htm", ".css", ".js", ".ts", ".tsx", ".jsx", ".py",
    ".sh", ".log", ".sql", ".toml", ".ini", ".cfg",
}


def _stage_for_hermes(task_id: str, src: Path, fname: str) -> Path:
    """Copy an uploaded file into HERMES_DATA_DIR/uploads/<task_id>/ when writable."""
    try:
        if HERMES_DATA_DIR.exists():
            dest_dir = HERMES_DATA_DIR / "uploads" / task_id
            dest_dir.mkdir(parents=True, exist_ok=True)
            dest = dest_dir / fname
            shutil.copy2(src, dest)
            return dest.resolve()
    except Exception:
        pass
    return src.resolve()


def _extract_zip_safely(zip_path: Path, dest_dir: Path) -> list[Path]:
    """Safely extract a zip archive while blocking zip-slip and macOS metadata junk."""
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest_root = dest_dir.resolve()
    extracted: list[Path] = []
    total_bytes = 0

    with zipfile.ZipFile(zip_path, "r") as zf:
        for info in zf.infolist():
            if info.is_dir():
                continue
            name = info.filename.replace("\\", "/")
            parts = [p for p in name.split("/") if p]
            if not parts or parts[0] == "__MACOSX" or parts[-1].startswith("._"):
                continue
            if len(extracted) >= MAX_ZIP_FILES:
                break
            if total_bytes + info.file_size > MAX_ZIP_BYTES:
                break
            target = (dest_root / Path(*parts)).resolve()
            if dest_root not in target.parents:
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(info, "r") as src_f, open(target, "wb") as dst_f:
                shutil.copyfileobj(src_f, dst_f)
            total_bytes += info.file_size
            extracted.append(target)

    return sorted(extracted)


def _read_document(path: Path) -> str:
    if not path.exists():
        return ""
    if path.suffix.lower() == ".pdf":
        try:
            reader = PdfReader(str(path))
            pages = [page.extract_text() or "" for page in reader.pages[:25]]
            return "\n\n".join(pages).strip()[:MAX_DOC_CHARS] or "(Empty PDF)"
        except Exception as exc:
            return f"(Failed to read PDF: {exc})"
    return path.read_text(encoding="utf-8", errors="replace")[:MAX_DOC_CHARS]


def _prepare_attachments(
    task_id: str,
    ws_path: str,
    prompt: str,
    attachments: list[dict[str, Any]] | None,
) -> tuple[str, list[dict[str, Any]] | None, str]:
    """Stage uploads where Hermes can read them, auto-extract zips, and avoid binary-as-text."""
    if not attachments:
        return prompt, None, ""

    doc_sections: list[str] = []
    image_blocks: list[dict[str, Any]] = []
    inline_img_bytes = 0
    labels: list[str] = []

    for att in attachments:
        fname = Path(str(att.get("filename", ""))).name
        if not fname:
            continue
        fpath = Path(ws_path) / fname
        if not fpath.exists():
            continue
        labels.append(fname)
        staged = _stage_for_hermes(task_id, fpath, fname)
        ext = fpath.suffix.lower()

        if ext == ".zip":
            try:
                extract_dir = staged.parent / (staged.stem.strip() or "archive")
                extracted = _extract_zip_safely(staged, extract_dir)
                if extracted:
                    lines = [
                        f"- {p} ({max(1, round(p.stat().st_size / 1024))} KB)"
                        for p in extracted
                    ]
                    doc_sections.append(
                        f"[Attached Archive: {fname} — extracted {len(extracted)} files to {extract_dir}]\n"
                        + "\n".join(lines)
                    )
                else:
                    doc_sections.append(
                        f"[Attached Archive: {fname} saved at {staged} — no readable files extracted]"
                    )
            except Exception as exc:
                doc_sections.append(
                    f"[Attached Archive: {fname} saved at {staged} — failed to extract: {exc}]"
                )
        elif ext in IMAGE_EXTS:
            raw_bytes = fpath.read_bytes()
            doc_sections.append(
                f"[Attached Image: {fname} ({max(1, round(len(raw_bytes) / 1024))} KB) saved at {staged}]"
            )
            if (
                len(image_blocks) < MAX_INLINE_IMAGES
                and inline_img_bytes + len(raw_bytes) <= MAX_INLINE_IMAGE_BYTES
            ):
                mime = "image/jpeg" if ext in {".jpg", ".jpeg"} else f"image/{ext.lstrip('.')}"
                b64 = base64.b64encode(raw_bytes).decode("ascii")
                image_blocks.append({"type": "image_url", "image_url": {"url": f"data:{mime};base64,{b64}"}})
                inline_img_bytes += len(raw_bytes)
        elif ext == ".pdf" or ext in TEXT_EXTS:
            raw_doc = _read_document(fpath)
            header = f"[Attached Document: {fname} saved at {staged}]"
            doc_sections.append(f"{header}\n{raw_doc}" if raw_doc else header)
        else:
            size_kb = max(1, round(fpath.stat().st_size / 1024))
            doc_sections.append(
                f"[Attached File: {fname} ({size_kb} KB) saved at {staged} — binary file, inspect with tools/Python]"
            )

    enriched_text = prompt
    if doc_sections:
        enriched_text = f"{prompt}\n\n" + "\n\n".join(doc_sections)

    multimodal: list[dict[str, Any]] | None = None
    if image_blocks:
        multimodal = [{"type": "text", "text": enriched_text}, *image_blocks]

    display_suffix = f"\n\n[Attached: {', '.join(labels)}]" if labels else ""
    return enriched_text, multimodal, display_suffix


def _load_project_context(project_id: str | None) -> tuple[str, str]:
    """Return (project_name, shared_memory) for a task's project."""
    if not project_id:
        return ("", "")
    with get_db() as conn:
        row = conn.execute(
            "SELECT name, shared_memory FROM projects WHERE id = ?",
            (project_id,),
        ).fetchone()
    if not row:
        return ("", "")
    return (str(row["name"] or "").strip(), str(row["shared_memory"] or "").strip())


def _build_session_prefix(task: dict[str, Any]) -> str:
    """Build a lean context prefix injected once at the start of a fresh/compacted session."""
    blocks: list[str] = []
    proj_name, shared_mem = _load_project_context(task.get("project_id"))
    if shared_mem:
        label = f"Project Memory: {proj_name}" if proj_name else "Project Memory"
        blocks.append(f"[{label}]\n{shared_mem}\n[/Project Memory]")
    compacted = str(task.get("compacted_summary") or "").strip()
    if compacted:
        blocks.append(f"[Compacted Session Context]\n{compacted}\n[/Compacted Session Context]")
    return "\n\n".join(blocks)


def _build_hermes_messages(
    task_id: str,
    enriched_prompt: str,
    multimodal_content: list[dict[str, Any]] | None,
) -> list[dict[str, Any]]:
    """Load recent non-undone user/assistant messages with zero Loom prompt injection."""
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT role, content
            FROM messages
            WHERE task_id = ? AND undone = 0 AND role IN ('user', 'assistant')
            ORDER BY created_at DESC
            LIMIT ?
            """,
            (task_id, MAX_HISTORY_MESSAGES),
        ).fetchall()

    messages: list[dict[str, Any]] = [
        {"role": r["role"], "content": r["content"]} for r in reversed(rows)
    ]
    messages.append(
        {"role": "user", "content": multimodal_content if multimodal_content else enriched_prompt}
    )
    return messages


def _estimate_cost_from_catalog(model: str, prompt_tokens: int, completion_tokens: int) -> float:
    if not model or (prompt_tokens == 0 and completion_tokens == 0):
        return 0.0
    with get_db() as conn:
        row = conn.execute(
            "SELECT prompt_price, completion_price FROM model_catalog WHERE id = ?",
            (model,),
        ).fetchone()
    if not row:
        return 0.0
    p_price = float(row["prompt_price"] or 0.0)
    c_price = float(row["completion_price"] or 0.0)
    return max(0.0, prompt_tokens * p_price + completion_tokens * c_price)


def _record_ledger(
    user_id: str,
    task_id: str,
    generation_id: str,
    model: str,
    prompt_tokens: int,
    cached_tokens: int,
    completion_tokens: int,
    cost_usd: float,
) -> str:
    ledger_id = str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO cost_ledger (
                id, user_id, task_id, generation_id, model,
                prompt_tokens, cached_tokens, completion_tokens, cost_usd, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                ledger_id,
                user_id,
                task_id,
                generation_id,
                model,
                prompt_tokens,
                cached_tokens,
                completion_tokens,
                cost_usd,
                now,
            ),
        )
    return ledger_id


async def _snapshot_openrouter_usage() -> tuple[str, float] | None:
    """Snapshot live OpenRouter spend using /api/v1/key first, then /api/v1/credits."""
    try:
        key_usage = await openrouter.fetch_key_usage()
        if isinstance(key_usage.get("usage"), (int, float)):
            return ("key", float(key_usage["usage"]))
    except Exception:
        pass
    try:
        credits = await openrouter.fetch_credits()
        if isinstance(credits.get("total_usage"), (int, float)):
            return ("credits", float(credits["total_usage"]))
    except Exception:
        pass
    return None


async def _fetch_usage_value(source: str) -> float | None:
    if source == "key":
        data = await openrouter.fetch_key_usage()
        val = data.get("usage")
    else:
        data = await openrouter.fetch_credits()
        val = data.get("total_usage")
    return float(val) if isinstance(val, (int, float)) else None


async def _reconcile_openrouter_cost(
    task_id: str,
    msg_id: str,
    ledger_id: str,
    source: str,
    usage_before: float,
) -> None:
    """Re-check OpenRouter usage after delays so settled spend replaces $0.0000."""
    for delay in (1.5, 3.0, 6.0, 12.0):
        await asyncio.sleep(delay)
        try:
            total_after = await _fetch_usage_value(source)
            if total_after is None:
                continue
            delta = round(total_after - usage_before, 6)
            if delta > 0.0:
                with get_db() as conn:
                    conn.execute(
                        "UPDATE cost_ledger SET cost_usd = ? WHERE id = ?",
                        (delta, ledger_id),
                    )
                    conn.execute(
                        "UPDATE messages SET cost_usd = ? WHERE id = ?",
                        (delta, msg_id),
                    )
                    conn.execute(
                        "UPDATE tasks SET total_cost_usd = total_cost_usd + ? WHERE id = ?",
                        (delta, task_id),
                    )
                return
        except Exception:
            continue


async def run_turn_stream(
    user: dict[str, Any],
    task: dict[str, Any],
    user_prompt: str,
    model: str = "",
    attachments: list[dict[str, Any]] | None = None,
) -> AsyncIterator[dict[str, Any]]:
    """Stream a turn through Hermes Agent :8642/v1 and persist message + spend."""
    now = datetime.now(timezone.utc).isoformat()
    task_id = task["id"]
    ws_path = task["workspace_path"]

    if attachments:
        yield {"type": "status", "text": "Preparing attachments..."}
    enriched_prompt, multimodal_content, display_suffix = _prepare_attachments(
        task_id, ws_path, user_prompt, attachments
    )

    prev_response_id = str(task.get("hermes_response_id") or "").strip()
    effective_prompt = enriched_prompt
    effective_multimodal = multimodal_content
    if not prev_response_id:
        prefix = _build_session_prefix(task)
        if prefix:
            effective_prompt = f"{prefix}\n\n{enriched_prompt}"
            if multimodal_content:
                effective_multimodal = [
                    {**blk, "text": f"{prefix}\n\n{blk.get('text', '')}"}
                    if blk.get("type") == "text"
                    else blk
                    for blk in multimodal_content
                ]

    fallback_messages = _build_hermes_messages(task_id, effective_prompt, effective_multimodal)

    if effective_multimodal:
        parts: list[dict[str, Any]] = []
        for blk in effective_multimodal:
            if blk.get("type") == "text":
                parts.append({"type": "input_text", "text": str(blk.get("text") or "")})
            elif blk.get("type") == "image_url":
                url_val = (blk.get("image_url") or {}).get("url") or ""
                if url_val:
                    parts.append({"type": "input_image", "image_url": url_val})
        input_content: Any = [{"role": "user", "content": parts}]
    else:
        input_content = effective_prompt

    user_msg_id = str(uuid.uuid4())
    with get_db() as conn:
        conn.execute(
            "INSERT INTO messages (id, task_id, role, content, created_at) VALUES (?, ?, 'user', ?, ?)",
            (user_msg_id, task_id, user_prompt + display_suffix, now),
        )
        if task.get("title") in ("New Task", "New Scratchpad"):
            new_title = user_prompt.strip()[:40] + ("…" if len(user_prompt.strip()) > 40 else "")
            conn.execute(
                "UPDATE tasks SET title = ?, updated_at = ? WHERE id = ?",
                (new_title, now, task_id),
            )

    usage_snapshot = await _snapshot_openrouter_usage()

    yield {"type": "status", "text": "Connecting to Hermes..."}

    content_parts: list[str] = []
    thinking_parts: list[str] = []
    fallback_tool_logs: list[dict[str, Any]] = []
    done_ev: dict[str, Any] | None = None

    async for ev in hermes.responses_stream(
        input_content=input_content,
        fallback_messages=fallback_messages,
        model=model,
        previous_response_id=prev_response_id,
        session_id=task_id,
    ):
        ev_type = ev.get("type")
        if ev_type == "route":
            yield {"type": "route", "model": ev.get("model", "hermes-agent"), "is_local": False}
        elif ev_type == "thinking":
            thinking_parts.append(ev.get("content", ""))
            yield {"type": "thinking", "content": ev.get("content", "")}
        elif ev_type in ("tool_start", "tool_update", "tool_done"):
            yield ev
            if ev_type == "tool_start":
                fallback_tool_logs.append(
                    {"name": str(ev.get("name") or ""), "summary": str(ev.get("args") or ""), "raw": ""}
                )
        elif ev_type == "delta":
            content_parts.append(ev.get("content", ""))
            yield {"type": "delta", "content": ev.get("content", "")}
        elif ev_type in ("approval_request", "approval_responded"):
            yield ev
        elif ev_type == "done":
            done_ev = ev

    final_text = (done_ev.get("content") if done_ev else "".join(content_parts)).strip() or "Completed."
    thinking_text = (done_ev.get("thinking") if done_ev else "".join(thinking_parts)).strip()
    actual_model = str((done_ev or {}).get("model") or model or "hermes-agent")
    short_model = actual_model.split("/")[-1]
    prompt_tokens = int((done_ev or {}).get("prompt_tokens") or 0)
    cached_tokens = int((done_ev or {}).get("cached_tokens") or 0)
    completion_tokens = int((done_ev or {}).get("completion_tokens") or 0)
    cached_pct = int((done_ev or {}).get("cached_pct") or 0)
    gen_id = str((done_ev or {}).get("generation_id") or "")
    turn_cost = float((done_ev or {}).get("cost_usd") or 0.0)

    if turn_cost <= 0.0 and usage_snapshot is not None:
        source, usage_before = usage_snapshot
        for pause in (0.0, 0.8):
            if pause > 0:
                await asyncio.sleep(pause)
            try:
                total_after = await _fetch_usage_value(source)
                if total_after is not None:
                    delta = total_after - usage_before
                    if delta > 0.0:
                        turn_cost = round(delta, 6)
                        break
            except Exception:
                pass

    if turn_cost <= 0.0:
        turn_cost = round(_estimate_cost_from_catalog(actual_model, prompt_tokens, completion_tokens), 6)
        if turn_cost <= 0.0 and actual_model == "hermes-agent":
            configured_default = str(get_all_settings().get("hermes_default_model") or "").strip()
            if configured_default:
                turn_cost = round(
                    _estimate_cost_from_catalog(configured_default, prompt_tokens, completion_tokens),
                    6,
                )

    tool_logs: list[dict[str, Any]] = []
    final_tool_logs = (done_ev.get("tool_logs") if done_ev else None)
    if isinstance(final_tool_logs, list) and final_tool_logs:
        tool_logs.extend(final_tool_logs)
    elif fallback_tool_logs:
        tool_logs.extend(fallback_tool_logs)
    if thinking_text:
        tool_logs.append({"name": "thinking", "summary": thinking_text[:220], "raw": thinking_text[:8000]})

    new_response_id = str((done_ev or {}).get("response_id") or prev_response_id).strip()

    route_label = f"Hermes → {short_model}" + (f" · {cached_pct}% cached" if cached_pct > 0 else "")
    msg_id = str(uuid.uuid4())
    now_done = datetime.now(timezone.utc).isoformat()

    ledger_id = _record_ledger(
        user["id"],
        task_id,
        gen_id,
        actual_model,
        prompt_tokens,
        cached_tokens,
        completion_tokens,
        turn_cost,
    )

    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO messages (
                id, task_id, role, content, model_used, cost_usd, cached_pct,
                tool_logs_json, created_at
            ) VALUES (?, ?, 'assistant', ?, ?, ?, ?, ?, ?)
            """,
            (
                msg_id,
                task_id,
                final_text,
                short_model,
                turn_cost,
                cached_pct,
                json.dumps(tool_logs),
                now_done,
            ),
        )
        conn.execute(
            "UPDATE tasks SET total_cost_usd = total_cost_usd + ?, route_label = ?, hermes_response_id = ?, updated_at = ? WHERE id = ?",
            (turn_cost, route_label, new_response_id, now_done, task_id),
        )

    if turn_cost <= 0.0 and usage_snapshot is not None:
        source, usage_before = usage_snapshot
        asyncio.create_task(
            _reconcile_openrouter_cost(task_id, msg_id, ledger_id, source, usage_before)
        )

    asyncio.create_task(_maybe_auto_compact(user, task_id, prompt_tokens))

    yield {"type": "done", "message_id": msg_id, "route": route_label, "cost_usd": turn_cost}


async def run_turn(
    user: dict[str, Any],
    task: dict[str, Any],
    user_prompt: str,
    model: str = "",
    attachments: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Non-streaming wrapper around run_turn_stream for POST /messages."""
    last_done: dict[str, Any] = {"message_id": "", "route": "Hermes", "cost_usd": 0.0}
    async for ev in run_turn_stream(
        user=user,
        task=task,
        user_prompt=user_prompt,
        model=model,
        attachments=attachments,
    ):
        if ev.get("type") == "done":
            last_done = ev
    return {
        "message_id": last_done.get("message_id", ""),
        "route": last_done.get("route", "Hermes"),
        "cost_usd": last_done.get("cost_usd", 0.0),
    }


def _slugify(raw: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9]+", "-", (raw or "").strip().lower()).strip("-")
    return cleaned[:48] or "session"


def _working_memory_path(task: dict[str, Any], project_name: str) -> str:
    settings = get_all_settings()
    vault_root = str(
        settings.get("obsidian_vault_path") or DEFAULT_OBSIDIAN_VAULT_PATH
    ).rstrip("/\\")
    slug = _slugify(project_name if project_name else str(task.get("title") or task.get("id") or "session"))
    return f"{vault_root}/working-memory/{slug}.md"


def _estimate_active_context_tokens(
    task_id: str,
    compacted_up_to_idx: int,
    compacted_summary: str,
) -> int:
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT content, model_used
            FROM messages
            WHERE task_id = ? AND undone = 0 AND role IN ('user', 'assistant')
            ORDER BY created_at ASC
            """,
            (task_id,),
        ).fetchall()
    active_rows = [r for r in rows[compacted_up_to_idx:] if r["model_used"] != "compacted"]
    chars = sum(len(str(r["content"] or "")) for r in active_rows) + len(compacted_summary or "")
    return chars // 4


def _replace_project_checkpoint(existing: str, task_id: str, section_body: str) -> str:
    """Idempotently replace a task's auto-checkpoint section so shared_memory stays lean."""
    start_tag = f"<!-- loom-checkpoint:{task_id[:8]}:start -->"
    end_tag = f"<!-- loom-checkpoint:{task_id[:8]}:end -->"
    block = f"{start_tag}\n{section_body}\n{end_tag}"
    if start_tag in existing and end_tag in existing:
        pattern = re.escape(start_tag) + r".*?" + re.escape(end_tag)
        return re.sub(pattern, block, existing, flags=re.DOTALL).strip()
    existing_clean = existing.strip()
    return f"{existing_clean}\n\n{block}" if existing_clean else block


async def _maybe_auto_compact(
    user: dict[str, Any],
    task_id: str,
    last_prompt_tokens: int,
) -> None:
    """Automatically sync granular details to Obsidian & Hindsight and compact when context grows."""
    if task_id in _compacting_tasks:
        return
    try:
        settings = get_all_settings()
        threshold = int(settings.get("auto_compact_tokens", DEFAULT_AUTO_COMPACT_TOKENS) or 0)
        if threshold <= 0:
            return
        with get_db() as conn:
            row = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
        if not row:
            return
        task = dict(row)
        est_tokens = _estimate_active_context_tokens(
            task_id,
            int(task.get("compacted_up_to_idx") or 0),
            str(task.get("compacted_summary") or ""),
        )
        # Only count conversation growth — Hermes's own system prompt + tool definitions
        # add ~8-12k fixed tokens on every call and would otherwise trigger compaction on turn 1.
        if est_tokens < threshold:
            return
        await compact_task_context(
            user=user,
            task=task,
            save_to_project=bool(task.get("project_id")),
            sync_working_memory=True,
            is_auto=True,
        )
    except Exception:
        pass


async def compact_task_context(
    user: dict[str, Any],
    task: dict[str, Any],
    save_to_project: bool = False,
    sync_working_memory: bool = True,
    is_auto: bool = False,
) -> dict[str, Any]:
    """Losslessly sync granular facts to Obsidian & Hindsight, then compact active context."""
    task_id = task["id"]
    if task_id in _compacting_tasks:
        return {
            "ok": False,
            "summary": str(task.get("compacted_summary") or ""),
            "before_tokens": 0,
            "after_tokens": 0,
            "task": task,
        }
    _compacting_tasks.add(task_id)
    try:
        with get_db() as conn:
            all_rows = conn.execute(
                """
                SELECT role, content, model_used
                FROM messages
                WHERE task_id = ? AND undone = 0 AND role IN ('user', 'assistant')
                ORDER BY created_at ASC
                """,
                (task_id,),
            ).fetchall()

        start_idx = int(task.get("compacted_up_to_idx") or 0)
        slice_rows = [r for r in all_rows[start_idx:] if r["model_used"] != "compacted"]
        if not slice_rows:
            slice_rows = [r for r in all_rows if r["model_used"] != "compacted"]

        prev_summary = str(task.get("compacted_summary") or "").strip()
        before_tokens = (
            sum(len(str(r["content"] or "")) for r in slice_rows) // 4
            + len(prev_summary) // 4
        )

        if not slice_rows:
            return {
                "ok": True,
                "summary": prev_summary,
                "before_tokens": before_tokens,
                "after_tokens": len(prev_summary) // 4,
                "task": task,
            }

        project_name, _ = _load_project_context(task.get("project_id"))
        wm_path = _working_memory_path(task, project_name)

        transcript_lines: list[str] = []
        if prev_summary:
            transcript_lines.append(f"[Previous Compacted Context]\n{prev_summary}\n")
        for r in slice_rows:
            role_label = "USER" if r["role"] == "user" else "ASSISTANT"
            text = str(r["content"] or "").strip()
            if len(text) > 6000:
                text = text[:6000] + "\n...[truncated]"
            transcript_lines.append(f"{role_label}: {text}")

        if sync_working_memory:
            compact_prompt = (
                "You are performing LOSSLESS working-memory checkpointing so the active chat can reset "
                "its token window without losing ANY granular details.\n\n"
                f"1. Read `{wm_path}` if it already exists, then write/update `{wm_path}` with EVERY "
                "granular fact from the conversation below merged cleanly (exact dollar figures, APRs, "
                "dates, account names, tables, formulas, configs, file paths, decisions, and open items). "
                "Do NOT drop or round numbers.\n"
                f"2. Use Hindsight retain to store the key durable facts, decisions, and the exact note "
                f"path `{wm_path}` so future turns can recall them immediately.\n"
                "3. Return ONLY a crisp active handoff brief (under 280 words) using these exact headings:\n"
                f"**Working Memory File** (include `{wm_path}`), **Decisions**, **Current State**, **Open Next Steps**.\n\n"
                + "\n\n".join(transcript_lines)
            )
        else:
            compact_prompt = (
                "Compress the following conversation into a crisp, high-signal handoff summary "
                "so a fresh session can continue seamlessly with minimal tokens. "
                "Use short bullets under these exact headings: "
                "**Decisions**, **Key Facts & Configs**, **Files / Paths**, **Open Next Steps**. "
                "Stay under 280 words. Do not call any tools.\n\n"
                + "\n\n".join(transcript_lines)
            )

        parts: list[str] = []
        done_ev: dict[str, Any] | None = None
        async for ev in hermes.responses_stream(
            input_content=compact_prompt,
            fallback_messages=[{"role": "user", "content": compact_prompt}],
            model="",
            previous_response_id="",
            session_id=f"compact-{task_id[:8]}",
        ):
            if ev.get("type") == "delta":
                parts.append(str(ev.get("content") or ""))
            elif ev.get("type") == "done":
                done_ev = ev

        summary = ((done_ev.get("content") if done_ev else "") or "".join(parts)).strip()
        if not summary:
            raise RuntimeError("Hermes returned an empty compaction summary")

        after_tokens = max(1, len(summary) // 4)
        now = datetime.now(timezone.utc).isoformat()
        date_label = now[:10]
        divider_id = str(uuid.uuid4())
        prefix_lbl = "auto-compacted" if is_auto else "compacted"
        sync_lbl = " · synced to Obsidian & Hindsight" if sync_working_memory else ""
        tool_logs = [
            {
                "name": "compact",
                "summary": f"{prefix_lbl}: ~{before_tokens} → ~{after_tokens} tok{sync_lbl}",
                "raw": "",
            }
        ]
        updated_project_memory: str | None = None

        with get_db() as conn:
            conn.execute(
                """
                UPDATE tasks
                SET compacted_summary = ?, compacted_up_to_idx = ?, hermes_response_id = '',
                    route_label = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    summary,
                    len(all_rows) + 1,
                    "Hermes · Auto-Compacted" if is_auto else "Hermes · Compacted",
                    now,
                    task_id,
                ),
            )
            conn.execute(
                """
                INSERT INTO messages (
                    id, task_id, role, content, model_used, cost_usd, cached_pct,
                    tool_logs_json, created_at
                ) VALUES (?, ?, 'assistant', ?, 'compacted', 0.0, 0, ?, ?)
                """,
                (divider_id, task_id, summary, json.dumps(tool_logs), now),
            )
            if save_to_project and task.get("project_id"):
                prow = conn.execute(
                    "SELECT shared_memory FROM projects WHERE id = ? AND user_id = ?",
                    (task["project_id"], user["id"]),
                ).fetchone()
                if prow is not None:
                    existing = str(prow["shared_memory"] or "")
                    section_body = (
                        f"### Checkpoint: {task.get('title') or 'session'} ({date_label})\n"
                        f"Full granular note: `{wm_path}`\n\n{summary}"
                    )
                    updated_project_memory = _replace_project_checkpoint(
                        existing, task_id, section_body
                    )
                    conn.execute(
                        "UPDATE projects SET shared_memory = ? WHERE id = ? AND user_id = ?",
                        (updated_project_memory, task["project_id"], user["id"]),
                    )
            updated_task = dict(
                conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
            )

        result: dict[str, Any] = {
            "ok": True,
            "summary": summary,
            "before_tokens": before_tokens,
            "after_tokens": after_tokens,
            "working_memory_path": wm_path,
            "task": updated_task,
        }
        if updated_project_memory is not None:
            result["project_memory"] = updated_project_memory
        return result
    finally:
        _compacting_tasks.discard(task_id)
