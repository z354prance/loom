"""Cache-friendly 3-tier context assembly and background compaction."""

from typing import Any

from ..db import get_db
from ..providers import local_m4
from .memory import retrieve_relevant_memories

RECENT_TURNS_KEEP = 6
COMPACT_THRESHOLD_MESSAGES = 10


def estimate_tokens(text: str) -> int:
    """Fast ~4-chars-per-token estimator."""
    return max(0, (len(text) + 3) // 4) if text else 0


def build_pinned_system_prompt(
    user_profile: str,
    workspace_path: str,
    project_name: str | None,
    agent_system_prompt: str = "",
    project_memory: str = "",
) -> str:
    """Construct the stable prompt prefix so OpenRouter prompt caching hits."""
    profile_block = user_profile.strip() or "User runs Loom on Unraid with a 24GB M4 Mac Mini on LAN."
    proj_line = f"Active Project: {project_name} ({workspace_path})" if project_name else f"Workspace: {workspace_path} (Quick Task)"
    base = (
        "You are Loom, a concise, highly capable all-rounder AI assistant and coding agent.\n"
        "Use surgical edits, verify code changes with tests when appropriate, and keep responses clear.\n"
        f"{proj_line}\n"
        f"User Profile: {profile_block}"
    )
    if project_memory.strip():
        base += f"\nShared Project Brief (pinned, cached):\n{project_memory.strip()[:1200]}"
    if agent_system_prompt.strip():
        base += f"\nAgent Role Instructions: {agent_system_prompt.strip()}"
    return base


async def assemble_context(
    user: dict[str, Any],
    task: dict[str, Any],
    latest_user_prompt: str,
    project_name: str | None = None,
    multimodal_user_content: list[dict[str, Any]] | None = None,
    agent_system_prompt: str = "",
    project_memory: str = "",
) -> dict[str, Any]:
    """Assemble prompt messages + exact token breakdown for Context X-Ray."""
    if task.get("project_id") and (not project_name or not project_memory):
        with get_db() as conn:
            prow = conn.execute(
                "SELECT name, shared_memory FROM projects WHERE id = ?",
                (task["project_id"],),
            ).fetchone()
            if prow:
                project_name = project_name or prow["name"]
                project_memory = project_memory or (prow["shared_memory"] or "")

    system_text = build_pinned_system_prompt(
        user.get("user_profile", ""),
        task["workspace_path"],
        project_name,
        agent_system_prompt=agent_system_prompt,
        project_memory=project_memory,
    )

    memories = await retrieve_relevant_memories(
        user_id=user["id"],
        query=latest_user_prompt,
        project_id=task.get("project_id"),
        limit=4,
    )

    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT role, content, undone
            FROM messages
            WHERE task_id = ?
            ORDER BY created_at ASC
            """,
            (task["id"],),
        ).fetchall()

    active_msgs = [dict(r) for r in rows if not r["undone"]]
    compacted_idx = int(task.get("compacted_up_to_idx") or 0)
    recent_msgs = active_msgs[compacted_idx:]
    if len(recent_msgs) > RECENT_TURNS_KEEP:
        recent_msgs = recent_msgs[-RECENT_TURNS_KEEP:]

    summary_text = (task.get("compacted_summary") or "").strip()
    mem_text = "\n".join(f"- [{m['category']}] {m['content']}" for m in memories)

    # Assemble OpenAI-format messages keeping pinned system prompt first for caching
    llm_messages: list[dict[str, Any]] = [{"role": "system", "content": system_text}]
    if mem_text:
        llm_messages.append({"role": "system", "content": f"Relevant Memories:\n{mem_text}"})
    if summary_text:
        llm_messages.append({"role": "system", "content": f"Compacted Task Summary:\n{summary_text}"})

    for m in recent_msgs:
        llm_messages.append({"role": m["role"], "content": m["content"]})

    if multimodal_user_content:
        llm_messages.append({"role": "user", "content": multimodal_user_content})
    else:
        llm_messages.append({"role": "user", "content": latest_user_prompt})

    recent_tok = sum(estimate_tokens(m["content"]) for m in recent_msgs) + estimate_tokens(latest_user_prompt)
    tokens_breakdown = {
        "system": estimate_tokens(system_text),
        "memories": estimate_tokens(mem_text),
        "summary": estimate_tokens(summary_text),
        "recent": recent_tok,
    }

    return {
        "messages": llm_messages,
        "memories": memories,
        "tokens": tokens_breakdown,
    }


async def compact_task_history(task_id: str, force: bool = False) -> dict[str, Any]:
    """Fold older turns into tasks.compacted_summary using the M4 Mac Mini ($0.00)."""
    with get_db() as conn:
        task = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
        if not task:
            return {"compacted": False, "reason": "Task not found"}
        rows = conn.execute(
            "SELECT role, content, undone FROM messages WHERE task_id = ? ORDER BY created_at ASC",
            (task_id,),
        ).fetchall()

    active_msgs = [dict(r) for r in rows if not r["undone"]]
    compacted_idx = int(task["compacted_up_to_idx"] or 0)
    uncompacted = active_msgs[compacted_idx:]

    if not force and len(uncompacted) < COMPACT_THRESHOLD_MESSAGES:
        return {"compacted": False, "reason": "Below threshold"}

    if len(uncompacted) <= 4:
        return {"compacted": False, "reason": "Too few turns to compact"}

    to_fold = uncompacted[:-4]
    turns_text = "\n".join(f"{m['role'].upper()}: {m['content'][:1200]}" for m in to_fold)
    new_summary = await local_m4.compact_turns(task["compacted_summary"], turns_text)
    new_idx = compacted_idx + len(to_fold)

    with get_db() as conn:
        conn.execute(
            "UPDATE tasks SET compacted_summary = ?, compacted_up_to_idx = ? WHERE id = ?",
            (new_summary, new_idx, task_id),
        )

    return {
        "compacted": True,
        "folded_turns": len(to_fold),
        "summary": new_summary,
    }
