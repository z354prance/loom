"""Thin Hermes Agent turn proxy: streams :8642/v1 and records spend in SQLite."""

import asyncio
import base64
import json
import uuid
from collections.abc import AsyncIterator
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from pypdf import PdfReader

from ..db import get_all_settings, get_db
from ..providers import hermes, openrouter

MAX_HISTORY_MESSAGES = 40
MAX_DOC_CHARS = 16000


def _read_document(ws_path: str, filename: str) -> str:
    p = Path(ws_path) / filename
    if not p.exists():
        return ""
    if p.suffix.lower() == ".pdf":
        try:
            reader = PdfReader(str(p))
            pages = [page.extract_text() or "" for page in reader.pages[:25]]
            return "\n\n".join(pages).strip()[:MAX_DOC_CHARS] or "(Empty PDF)"
        except Exception as exc:
            return f"(Failed to read PDF: {exc})"
    return p.read_text(encoding="utf-8", errors="replace")[:MAX_DOC_CHARS]


def _prepare_attachments(
    ws_path: str,
    prompt: str,
    attachments: list[dict[str, Any]] | None,
) -> tuple[str, list[dict[str, Any]] | None, str]:
    """Attach images as base64 image_url blocks and inline text/PDF documents."""
    if not attachments:
        return prompt, None, ""

    doc_sections: list[str] = []
    image_blocks: list[dict[str, Any]] = []
    labels: list[str] = []

    for att in attachments:
        fname = Path(str(att.get("filename", ""))).name
        if not fname:
            continue
        fpath = Path(ws_path) / fname
        if not fpath.exists():
            continue
        labels.append(fname)
        ext = fpath.suffix.lower()
        if ext in {".png", ".jpg", ".jpeg", ".webp", ".gif"}:
            mime = "image/jpeg" if ext in {".jpg", ".jpeg"} else f"image/{ext.lstrip('.')}"
            b64 = base64.b64encode(fpath.read_bytes()).decode("ascii")
            image_blocks.append({"type": "image_url", "image_url": {"url": f"data:{mime};base64,{b64}"}})
        else:
            raw_doc = _read_document(ws_path, fname)
            if raw_doc:
                doc_sections.append(f"[Attached Document: {fname}]\n{raw_doc}")

    enriched_text = prompt
    if doc_sections:
        enriched_text = f"{prompt}\n\n" + "\n\n".join(doc_sections)

    multimodal: list[dict[str, Any]] | None = None
    if image_blocks:
        multimodal = [{"type": "text", "text": enriched_text}, *image_blocks]

    display_suffix = f"\n\n[Attached: {', '.join(labels)}]" if labels else ""
    return enriched_text, multimodal, display_suffix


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
        ws_path, user_prompt, attachments
    )

    fallback_messages = _build_hermes_messages(task_id, enriched_prompt, multimodal_content)
    prev_response_id = str(task.get("hermes_response_id") or "").strip()

    if multimodal_content:
        parts: list[dict[str, Any]] = []
        for blk in multimodal_content:
            if blk.get("type") == "text":
                parts.append({"type": "input_text", "text": str(blk.get("text") or "")})
            elif blk.get("type") == "image_url":
                url_val = (blk.get("image_url") or {}).get("url") or ""
                if url_val:
                    parts.append({"type": "input_image", "image_url": url_val})
        input_content: Any = [{"role": "user", "content": parts}]
    else:
        input_content = enriched_prompt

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
