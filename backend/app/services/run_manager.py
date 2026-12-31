"""Detached background run manager so browser refreshes never interrupt Hermes turns."""

import asyncio
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any

from . import agent, scheduler

CLEANUP_DELAY_SECONDS = 60.0


@dataclass
class ActiveRun:
    task_id: str
    user_id: str = ""
    task_title: str = "Task"
    events: list[dict[str, Any]] = field(default_factory=list)
    subscribers: set[asyncio.Queue[dict[str, Any] | None]] = field(default_factory=set)
    finished: bool = False
    cancelled: bool = False
    pending_approval: dict[str, Any] | None = None
    task: asyncio.Task[None] | None = None


_runs: dict[str, ActiveRun] = {}


def _broadcast(run: ActiveRun, event: dict[str, Any] | None) -> None:
    if event is not None:
        run.events.append(event)
    for q in list(run.subscribers):
        try:
            q.put_nowait(event)
        except Exception:
            pass


async def _cleanup_later(task_id: str, run: ActiveRun) -> None:
    await asyncio.sleep(CLEANUP_DELAY_SECONDS)
    if _runs.get(task_id) is run:
        _runs.pop(task_id, None)


async def _runner(
    run: ActiveRun,
    user: dict[str, Any],
    task_dict: dict[str, Any],
    prompt: str,
    model: str,
    attachments: list[dict[str, Any]] | None,
) -> None:
    preview = ""
    try:
        async for ev in agent.run_turn_stream(
            user=user,
            task=task_dict,
            user_prompt=prompt,
            model=model,
            attachments=attachments,
        ):
            if ev.get("type") == "delta" and len(preview) < 280:
                preview += str(ev.get("content") or "")
            elif ev.get("type") == "approval_request":
                run.pending_approval = ev
            elif ev.get("type") == "approval_responded":
                run.pending_approval = None
            _broadcast(run, ev)
    except asyncio.CancelledError:
        run.cancelled = True
        _broadcast(run, {"type": "error", "message": "Generation stopped"})
    except Exception as exc:
        _broadcast(run, {"type": "error", "message": str(exc)})
    finally:
        run.pending_approval = None
        run.finished = True
        _broadcast(run, None)
        if not run.cancelled:
            body = preview.strip()[:280] or "Turn completed."
            asyncio.create_task(scheduler.send_webhook(f"Loom · {run.task_title}", body))
        asyncio.create_task(_cleanup_later(run.task_id, run))


def get_run(task_id: str) -> ActiveRun | None:
    return _runs.get(task_id)


def is_running(task_id: str) -> bool:
    run = _runs.get(task_id)
    return bool(run and not run.finished)


def list_running_task_ids(user_id: str) -> list[str]:
    return [
        tid
        for tid, run in _runs.items()
        if not run.finished and (not run.user_id or run.user_id == user_id)
    ]


def start_run(
    task_id: str,
    user: dict[str, Any],
    task_dict: dict[str, Any],
    prompt: str,
    model: str,
    attachments: list[dict[str, Any]] | None,
) -> ActiveRun:
    """Start a detached Hermes turn, or return the active run if one is already in flight."""
    existing = _runs.get(task_id)
    if existing and not existing.finished:
        return existing
    run = ActiveRun(
        task_id=task_id,
        user_id=str(user.get("id") or ""),
        task_title=str(task_dict.get("title") or "Task"),
    )
    _runs[task_id] = run
    run.task = asyncio.create_task(
        _runner(run, user, task_dict, prompt, model, attachments)
    )
    return run


def stop_run(task_id: str) -> bool:
    """Explicitly cancel a running background Hermes turn."""
    run = _runs.get(task_id)
    if not run or run.finished or not run.task:
        return False
    run.cancelled = True
    run.task.cancel()
    return True


def notify_approval_responded(task_id: str, result: dict[str, Any]) -> None:
    """Clear pending approval and notify SSE subscribers."""
    run = _runs.get(task_id)
    if not run or run.finished:
        return
    run.pending_approval = None
    _broadcast(
        run,
        {
            "type": "approval_responded",
            "run_id": str(result.get("run_id") or ""),
            "request_id": str(result.get("request_id") or ""),
            "choice": str(result.get("choice") or ""),
            "resolved": bool(result.get("resolved", True)),
        },
    )


async def subscribe(run: ActiveRun) -> AsyncIterator[dict[str, Any]]:
    """Replay buffered events then stream live updates without cancelling the run on disconnect."""
    queue: asyncio.Queue[dict[str, Any] | None] = asyncio.Queue()
    snapshot = list(run.events)
    if not run.finished:
        run.subscribers.add(queue)
    try:
        for ev in snapshot:
            yield ev
        if run.finished:
            return
        while True:
            ev = await queue.get()
            if ev is None:
                break
            yield ev
    finally:
        run.subscribers.discard(queue)
