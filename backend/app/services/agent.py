"""End-to-end agent turn execution: routing, tool loop, cost ledger, and async memory/compaction."""

import asyncio
import base64
import json
import uuid
from collections.abc import AsyncIterator
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from ..db import get_all_settings, get_db
from ..providers import local_m4, openrouter
from ..tools import media, registry, web, workspace
from . import context, memory, router

MAX_TOOL_STEPS = 8


async def _prepare_attachments(
    ws_path: str,
    prompt: str,
    attachments: list[dict[str, Any]] | None,
) -> tuple[bool, str, list[dict[str, Any]] | None, str]:
    """Process image & document attachments; distill large docs on M4 Mini for $0.00."""
    if not attachments:
        return False, prompt, None, ""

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
            raw_doc = web.read_document(ws_path, fname)
            if len(raw_doc) > 4000:
                raw_doc = await local_m4.distill_text(f"document ({fname})", raw_doc)
            doc_sections.append(f"[Attached Document: {fname}]\n{raw_doc}")

    enriched_text = prompt
    if doc_sections:
        enriched_text = f"{prompt}\n\n" + "\n\n".join(doc_sections)

    multimodal: list[dict[str, Any]] | None = None
    if image_blocks:
        multimodal = [{"type": "text", "text": enriched_text}, *image_blocks]

    display_suffix = f"\n\n[Attached: {', '.join(labels)}]" if labels else ""
    return bool(image_blocks), enriched_text, multimodal, display_suffix


def _record_ledger(
    user_id: str,
    task_id: str,
    generation_id: str,
    model: str,
    prompt_tokens: int,
    cached_tokens: int,
    completion_tokens: int,
    cost_usd: float,
) -> None:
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
                str(uuid.uuid4()),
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


async def _post_turn_housekeeping(
    user_id: str,
    task_id: str,
    project_id: str | None,
    user_prompt: str,
    assistant_reply: str,
) -> None:
    """Async $0.00 housekeeping on M4 Mac Mini: extract memories & compact if threshold reached."""
    try:
        items = await local_m4.extract_memories(user_prompt, assistant_reply)
        for item in items:
            await memory.save_memory(
                user_id=user_id,
                category=item["category"],
                content=item["content"],
                project_id=project_id,
            )
    except Exception:
        pass
    try:
        await context.compact_task_history(task_id, force=False)
    except Exception:
        pass


def _resolve_agent(agent_id: str | None) -> dict[str, Any]:
    agents = get_all_settings().get("agents") or []
    if agent_id:
        for a in agents:
            if a.get("id") == agent_id:
                return a
    for a in agents:
        if a.get("id") == "general":
            return a
    return {"id": "general", "name": "Generalist", "mode": "auto", "tool_group": "all", "system_prompt": ""}


async def run_turn(
    user: dict[str, Any],
    task: dict[str, Any],
    user_prompt: str,
    mode: str = "auto",
    save_user_message: bool = True,
    attachments: list[dict[str, Any]] | None = None,
    agent_id: str | None = None,
) -> dict[str, Any]:
    """Execute a complete user turn and persist messages, costs, and canvas updates."""
    now = datetime.now(timezone.utc).isoformat()
    task_id = task["id"]
    ws_path = task["workspace_path"]
    project_name = None

    has_images, enriched_prompt, multimodal_content, display_suffix = await _prepare_attachments(
        ws_path, user_prompt, attachments
    )

    if task.get("project_id"):
        with get_db() as conn:
            prow = conn.execute("SELECT name FROM projects WHERE id = ?", (task["project_id"],)).fetchone()
            if prow:
                project_name = prow["name"]

    if save_user_message:
        user_msg_id = str(uuid.uuid4())
        with get_db() as conn:
            conn.execute(
                "INSERT INTO messages (id, task_id, role, content, created_at) VALUES (?, ?, 'user', ?, ?)",
                (user_msg_id, task_id, user_prompt + display_suffix, now),
            )
            if task["title"] in ("New Task", "New Scratchpad"):
                new_title = user_prompt.strip()[:40] + ("…" if len(user_prompt.strip()) > 40 else "")
                conn.execute("UPDATE tasks SET title = ?, updated_at = ? WHERE id = ?", (new_title, now, task_id))

    selected_agent = _resolve_agent(agent_id)
    effective_mode = selected_agent.get("mode", "auto") if mode == "auto" and selected_agent.get("mode") not in (None, "", "auto") else mode

    route = await router.route_prompt(
        prompt=enriched_prompt,
        requested_mode=effective_mode,
        has_project=bool(task.get("project_id")),
        has_image_attachment=has_images,
    )

    ctx = await context.assemble_context(
        user=user,
        task=task,
        latest_user_prompt=enriched_prompt,
        project_name=project_name,
        multimodal_user_content=multimodal_content,
        agent_system_prompt=selected_agent.get("system_prompt", ""),
    )

    # Direct Image Generation Tier
    if route["tier"] == "image":
        img_res = await media.tool_generate_image(user_prompt)
        files = img_res.get("files", [])
        cost = float(img_res.get("cost_usd", 0.0))
        raw_text = (img_res.get("text") or "").strip()
        if files:
            img_md = f"![Generated Image](/api/media/{files[0]})"
            reply_text = f"{raw_text}\n\n{img_md}" if raw_text else img_md
        else:
            reply_text = raw_text or "Image generation finished."
        canvas_obj = (
            {
                "type": "image",
                "file": files[0],
                "prompt": user_prompt,
                "enhanced_prompt": img_res.get("enhanced_prompt", user_prompt),
                "aspect_ratio": img_res.get("aspect_ratio", "1:1"),
                "model": img_res.get("model", ""),
                "reason": img_res.get("director_reason", ""),
            }
            if files
            else {"type": "none"}
        )
        msg_id = str(uuid.uuid4())
        route_label = f"Image → {img_res['model'].split('/')[-1]}"
        _record_ledger(user["id"], task_id, img_res.get("generation_id", ""), img_res["model"], 0, 0, 0, cost)
        with get_db() as conn:
            conn.execute(
                """
                INSERT INTO messages (id, task_id, role, content, model_used, cost_usd, cached_pct, created_at)
                VALUES (?, ?, 'assistant', ?, ?, ?, 0, ?)
                """,
                (msg_id, task_id, reply_text, img_res["model"], cost, datetime.now(timezone.utc).isoformat()),
            )
            conn.execute(
                "UPDATE tasks SET total_cost_usd = total_cost_usd + ?, route_label = ?, canvas_json = ?, updated_at = ? WHERE id = ?",
                (cost, route_label, json.dumps(canvas_obj), datetime.now(timezone.utc).isoformat(), task_id),
            )
        return {"message_id": msg_id, "route": route_label, "cost_usd": cost, "tokens": ctx["tokens"]}

    # Local M4 Mac Mini Tier ($0.00)
    if route["is_local"]:
        try:
            local_res = await local_m4.chat_completion(ctx["messages"])
            msg_id = str(uuid.uuid4())
            route_label = f"Auto → M4 Local ({local_res['model']})"
            with get_db() as conn:
                conn.execute(
                    """
                    INSERT INTO messages (id, task_id, role, content, model_used, cost_usd, cached_pct, created_at)
                    VALUES (?, ?, 'assistant', ?, ?, 0.0, 100, ?)
                    """,
                    (msg_id, task_id, local_res["content"], f"M4 Local · {local_res['model']}", datetime.now(timezone.utc).isoformat()),
                )
                conn.execute(
                    "UPDATE tasks SET route_label = ?, updated_at = ? WHERE id = ?",
                    (route_label, datetime.now(timezone.utc).isoformat(), task_id),
                )
            asyncio.create_task(
                _post_turn_housekeeping(user["id"], task_id, task.get("project_id"), user_prompt, local_res["content"])
            )
            return {"message_id": msg_id, "route": route_label, "cost_usd": 0.0, "tokens": ctx["tokens"]}
        except Exception:
            # Graceful fallback to OpenRouter Fast tier if M4 Mini is offline
            route["models"] = route["models"][1:] or ["google/gemini-2.5-flash-lite"]

    # Cloud OpenRouter Tier with Tool Loop & Failover
    checkpoint_sha = workspace.git_checkpoint(ws_path, f"pre-turn: {user_prompt[:40]}")
    llm_messages = list(ctx["messages"])
    total_turn_cost = 0.0
    last_model = route["models"][0]
    last_cached_pct = 0
    tool_logs: list[dict[str, Any]] = []
    canvas_obj: dict[str, Any] | None = None
    pending_approval: dict[str, Any] | None = None
    final_text = ""

    for _ in range(MAX_TOOL_STEPS):
        res = await openrouter.chat_completion_with_failover(
            models=route["models"],
            messages=llm_messages,
            tools=registry.get_all_tool_definitions(tool_group=selected_agent.get("tool_group", "all")),
        )
        last_model = res["model"]
        last_cached_pct = res["cached_pct"]
        total_turn_cost += res["cost_usd"]
        _record_ledger(
            user["id"],
            task_id,
            res["generation_id"],
            res["model"],
            res["prompt_tokens"],
            res["cached_tokens"],
            res["completion_tokens"],
            res["cost_usd"],
        )

        tool_calls = res.get("tool_calls") or []
        if not tool_calls:
            final_text = res["content"]
            break

        llm_messages.append({"role": "assistant", "content": res["content"] or "", "tool_calls": tool_calls})
        for tc in tool_calls:
            fn = tc.get("function") or {}
            tname = fn.get("name", "")
            targs = fn.get("arguments", "{}")
            t_res = await registry.execute_tool(tname, targs, task_id=task_id, workspace_path=ws_path)
            total_turn_cost += t_res["extra_cost"]
            tool_logs.append({"name": tname, "summary": t_res["llm_output"][:220], "raw": t_res["raw_output"][:4000]})
            if t_res["canvas_update"]:
                canvas_obj = t_res["canvas_update"]
            if t_res["requires_approval"]:
                pending_approval = t_res["requires_approval"]

            llm_messages.append(
                {
                    "role": "tool",
                    "tool_call_id": tc.get("id", str(uuid.uuid4())),
                    "content": t_res["llm_output"],
                }
            )

        if pending_approval:
            final_text = res["content"] or f"Paused for your approval before running `{pending_approval['command']}`."
            break
    else:
        final_text = final_text or "Completed tool execution steps."

    msg_id = str(uuid.uuid4())
    short_model = last_model.split("/")[-1]
    route_label = f"{route['tier'].title()} → {short_model} · {last_cached_pct}% cached"
    now_done = datetime.now(timezone.utc).isoformat()

    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO messages (
                id, task_id, role, content, model_used, cost_usd, cached_pct,
                tool_logs_json, approval_json, git_sha, created_at
            ) VALUES (?, ?, 'assistant', ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                msg_id,
                task_id,
                final_text,
                short_model,
                total_turn_cost,
                last_cached_pct,
                json.dumps(tool_logs),
                json.dumps(pending_approval) if pending_approval else None,
                checkpoint_sha,
                now_done,
            ),
        )
        if canvas_obj:
            conn.execute(
                "UPDATE tasks SET total_cost_usd = total_cost_usd + ?, route_label = ?, canvas_json = ?, updated_at = ? WHERE id = ?",
                (total_turn_cost, route_label, json.dumps(canvas_obj), now_done, task_id),
            )
        else:
            conn.execute(
                "UPDATE tasks SET total_cost_usd = total_cost_usd + ?, route_label = ?, updated_at = ? WHERE id = ?",
                (total_turn_cost, route_label, now_done, task_id),
            )

    asyncio.create_task(
        _post_turn_housekeeping(user["id"], task_id, task.get("project_id"), user_prompt, final_text)
    )
    return {"message_id": msg_id, "route": route_label, "cost_usd": total_turn_cost, "tokens": ctx["tokens"]}


async def run_turn_stream(
    user: dict[str, Any],
    task: dict[str, Any],
    user_prompt: str,
    mode: str = "auto",
    attachments: list[dict[str, Any]] | None = None,
    agent_id: str | None = None,
) -> AsyncIterator[dict[str, Any]]:
    """Stream a complete turn over SSE events: status, route, delta, tool, done, error."""
    now = datetime.now(timezone.utc).isoformat()
    task_id = task["id"]
    ws_path = task["workspace_path"]
    project_name = None

    if attachments:
        yield {"type": "status", "text": "Processing attachments..."}
    has_images, enriched_prompt, multimodal_content, display_suffix = await _prepare_attachments(
        ws_path, user_prompt, attachments
    )

    if task.get("project_id"):
        with get_db() as conn:
            prow = conn.execute("SELECT name FROM projects WHERE id = ?", (task["project_id"],)).fetchone()
            if prow:
                project_name = prow["name"]

    user_msg_id = str(uuid.uuid4())
    with get_db() as conn:
        conn.execute(
            "INSERT INTO messages (id, task_id, role, content, created_at) VALUES (?, ?, 'user', ?, ?)",
            (user_msg_id, task_id, user_prompt + display_suffix, now),
        )
        if task["title"] in ("New Task", "New Scratchpad"):
            new_title = user_prompt.strip()[:40] + ("…" if len(user_prompt.strip()) > 40 else "")
            conn.execute("UPDATE tasks SET title = ?, updated_at = ? WHERE id = ?", (new_title, now, task_id))

    selected_agent = _resolve_agent(agent_id)
    effective_mode = selected_agent.get("mode", "auto") if mode == "auto" and selected_agent.get("mode") not in (None, "", "auto") else mode

    yield {"type": "status", "text": "Routing & retrieving memories..."}
    route = await router.route_prompt(
        prompt=enriched_prompt,
        requested_mode=effective_mode,
        has_project=bool(task.get("project_id")),
        has_image_attachment=has_images,
    )
    ctx = await context.assemble_context(
        user=user,
        task=task,
        latest_user_prompt=enriched_prompt,
        project_name=project_name,
        multimodal_user_content=multimodal_content,
        agent_system_prompt=selected_agent.get("system_prompt", ""),
    )

    if route["tier"] == "image":
        yield {"type": "status", "text": "M4 Director optimizing prompt & model..."}
        img_res = await media.tool_generate_image(user_prompt)
        yield {"type": "route", "model": img_res["model"].split("/")[-1], "is_local": False}
        files = img_res.get("files", [])
        cost = float(img_res.get("cost_usd", 0.0))
        raw_text = (img_res.get("text") or "").strip()
        if files:
            img_md = f"![Generated Image](/api/media/{files[0]})"
            reply_text = f"{raw_text}\n\n{img_md}" if raw_text else img_md
        else:
            reply_text = raw_text or "Image generation finished."
        canvas_obj = (
            {
                "type": "image",
                "file": files[0],
                "prompt": user_prompt,
                "enhanced_prompt": img_res.get("enhanced_prompt", user_prompt),
                "aspect_ratio": img_res.get("aspect_ratio", "1:1"),
                "model": img_res.get("model", ""),
                "reason": img_res.get("director_reason", ""),
            }
            if files
            else {"type": "none"}
        )
        msg_id = str(uuid.uuid4())
        route_label = f"Image → {img_res['model'].split('/')[-1]}"
        _record_ledger(user["id"], task_id, img_res.get("generation_id", ""), img_res["model"], 0, 0, 0, cost)
        with get_db() as conn:
            conn.execute(
                "INSERT INTO messages (id, task_id, role, content, model_used, cost_usd, cached_pct, created_at) VALUES (?, ?, 'assistant', ?, ?, ?, 0, ?)",
                (msg_id, task_id, reply_text, img_res["model"], cost, datetime.now(timezone.utc).isoformat()),
            )
            conn.execute(
                "UPDATE tasks SET total_cost_usd = total_cost_usd + ?, route_label = ?, canvas_json = ?, updated_at = ? WHERE id = ?",
                (cost, route_label, json.dumps(canvas_obj), datetime.now(timezone.utc).isoformat(), task_id),
            )
        yield {"type": "delta", "content": reply_text}
        yield {"type": "done", "message_id": msg_id, "route": route_label, "cost_usd": cost}
        return

    if route["is_local"]:
        yield {"type": "route", "model": "M4 Local", "is_local": True}
        try:
            final_local = ""
            local_model = "qwen2.5:14b"
            async for ev in local_m4.chat_completion_stream(ctx["messages"]):
                if ev["type"] == "delta":
                    final_local += ev["content"]
                    yield {"type": "delta", "content": ev["content"]}
                elif ev["type"] == "done":
                    final_local = ev["content"]
                    local_model = ev["model"]
            msg_id = str(uuid.uuid4())
            route_label = f"Auto → M4 Local ({local_model})"
            with get_db() as conn:
                conn.execute(
                    "INSERT INTO messages (id, task_id, role, content, model_used, cost_usd, cached_pct, created_at) VALUES (?, ?, 'assistant', ?, ?, 0.0, 100, ?)",
                    (msg_id, task_id, final_local, f"M4 Local · {local_model}", datetime.now(timezone.utc).isoformat()),
                )
                conn.execute(
                    "UPDATE tasks SET route_label = ?, updated_at = ? WHERE id = ?",
                    (route_label, datetime.now(timezone.utc).isoformat(), task_id),
                )
            asyncio.create_task(
                _post_turn_housekeeping(user["id"], task_id, task.get("project_id"), user_prompt, final_local)
            )
            yield {"type": "done", "message_id": msg_id, "route": route_label, "cost_usd": 0.0}
            return
        except Exception:
            route["models"] = route["models"][1:] or ["google/gemini-2.5-flash-lite"]

    yield {"type": "route", "model": route["models"][0].split("/")[-1], "is_local": False}
    checkpoint_sha = workspace.git_checkpoint(ws_path, f"pre-turn: {user_prompt[:40]}")
    llm_messages = list(ctx["messages"])
    total_turn_cost = 0.0
    last_model = route["models"][0]
    last_cached_pct = 0
    tool_logs: list[dict[str, Any]] = []
    canvas_obj: dict[str, Any] | None = None
    pending_approval: dict[str, Any] | None = None
    final_text_parts: list[str] = []

    for _ in range(MAX_TOOL_STEPS):
        step_done: dict[str, Any] | None = None
        async for ev in openrouter.chat_completion_stream_with_failover(
            models=route["models"],
            messages=llm_messages,
            tools=registry.get_all_tool_definitions(tool_group=selected_agent.get("tool_group", "all")),
        ):
            if ev["type"] == "delta":
                final_text_parts.append(ev["content"])
                yield {"type": "delta", "content": ev["content"]}
            elif ev["type"] == "done":
                step_done = ev

        if not step_done:
            break
        last_model = step_done["model"]
        last_cached_pct = step_done["cached_pct"]
        total_turn_cost += step_done["cost_usd"]
        _record_ledger(
            user["id"],
            task_id,
            step_done["generation_id"],
            step_done["model"],
            step_done["prompt_tokens"],
            step_done["cached_tokens"],
            step_done["completion_tokens"],
            step_done["cost_usd"],
        )

        tool_calls = step_done.get("tool_calls") or []
        if not tool_calls:
            break

        llm_messages.append({"role": "assistant", "content": step_done["content"] or "", "tool_calls": tool_calls})
        for tc in tool_calls:
            fn = tc.get("function") or {}
            tname = fn.get("name", "")
            targs = fn.get("arguments", "{}")
            yield {"type": "status", "text": f"Running {tname}..."}
            t_res = await registry.execute_tool(tname, targs, task_id=task_id, workspace_path=ws_path)
            total_turn_cost += t_res["extra_cost"]
            tool_logs.append({"name": tname, "summary": t_res["llm_output"][:220], "raw": t_res["raw_output"][:4000]})
            if t_res["canvas_update"]:
                canvas_obj = t_res["canvas_update"]
            if t_res["requires_approval"]:
                pending_approval = t_res["requires_approval"]
            llm_messages.append(
                {
                    "role": "tool",
                    "tool_call_id": tc.get("id", str(uuid.uuid4())),
                    "content": t_res["llm_output"],
                }
            )

        if pending_approval:
            pause_note = f"\n\nPaused for your approval before running `{pending_approval['command']}`."
            final_text_parts.append(pause_note)
            yield {"type": "delta", "content": pause_note}
            break

    final_text = "".join(final_text_parts).strip() or "Completed."
    msg_id = str(uuid.uuid4())
    short_model = last_model.split("/")[-1]
    route_label = f"{route['tier'].title()} → {short_model} · {last_cached_pct}% cached"
    now_done = datetime.now(timezone.utc).isoformat()

    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO messages (
                id, task_id, role, content, model_used, cost_usd, cached_pct,
                tool_logs_json, approval_json, git_sha, created_at
            ) VALUES (?, ?, 'assistant', ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                msg_id,
                task_id,
                final_text,
                short_model,
                total_turn_cost,
                last_cached_pct,
                json.dumps(tool_logs),
                json.dumps(pending_approval) if pending_approval else None,
                checkpoint_sha,
                now_done,
            ),
        )
        if canvas_obj:
            conn.execute(
                "UPDATE tasks SET total_cost_usd = total_cost_usd + ?, route_label = ?, canvas_json = ?, updated_at = ? WHERE id = ?",
                (total_turn_cost, route_label, json.dumps(canvas_obj), now_done, task_id),
            )
        else:
            conn.execute(
                "UPDATE tasks SET total_cost_usd = total_cost_usd + ?, route_label = ?, updated_at = ? WHERE id = ?",
                (total_turn_cost, route_label, now_done, task_id),
            )

    asyncio.create_task(
        _post_turn_housekeeping(user["id"], task_id, task.get("project_id"), user_prompt, final_text)
    )
    yield {"type": "done", "message_id": msg_id, "route": route_label, "cost_usd": total_turn_cost}
