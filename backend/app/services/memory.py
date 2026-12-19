"""Semantic memory store + deduplication + compact user profile."""

import json
import math
import uuid
from datetime import datetime, timezone
from typing import Any

from ..db import get_db
from ..providers import local_m4


def _cosine_sim(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na == 0.0 or nb == 0.0:
        return 0.0
    return dot / (na * nb)


def _keyword_score(query: str, text: str) -> float:
    q_words = {w for w in query.lower().split() if len(w) > 2}
    t_words = {w for w in text.lower().split() if len(w) > 2}
    if not q_words or not t_words:
        return 0.0
    return len(q_words & t_words) / max(len(q_words), 1)


async def retrieve_relevant_memories(
    user_id: str,
    query: str,
    project_id: str | None = None,
    limit: int = 4,
) -> list[dict[str, Any]]:
    """Return top-k semantic memory cards scoped to user (+ optional project)."""
    query_vec = await local_m4.get_embedding(query)
    with get_db() as conn:
        if project_id:
            rows = conn.execute(
                """
                SELECT id, project_id, category, content, embedding_json, confidence, use_count
                FROM memories
                WHERE user_id = ? AND (project_id IS NULL OR project_id = ?)
                """,
                (user_id, project_id),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT id, project_id, category, content, embedding_json, confidence, use_count
                FROM memories
                WHERE user_id = ? AND project_id IS NULL
                """,
                (user_id,),
            ).fetchall()

    scored: list[tuple[float, dict[str, Any]]] = []
    for row in rows:
        emb = []
        try:
            emb = json.loads(row["embedding_json"])
        except Exception:
            pass
        sim = _cosine_sim(query_vec, emb) if query_vec and emb else _keyword_score(query, row["content"])
        if project_id and row["project_id"] == project_id:
            sim += 0.15  # mild boost for project-scoped memories
        if sim > 0.05 or len(rows) <= limit:
            scored.append(
                (
                    sim,
                    {
                        "id": row["id"],
                        "category": row["category"],
                        "content": row["content"],
                        "project_id": row["project_id"],
                        "confidence": row["confidence"],
                        "score": round(sim, 3),
                    },
                )
            )

    scored.sort(key=lambda x: x[0], reverse=True)
    top = [item for _, item in scored[:limit]]

    if top:
        now = datetime.now(timezone.utc).isoformat()
        with get_db() as conn:
            for item in top:
                conn.execute(
                    "UPDATE memories SET use_count = use_count + 1, last_used_at = ? WHERE id = ?",
                    (now, item["id"]),
                )
    return top


async def save_memory(
    user_id: str,
    category: str,
    content: str,
    project_id: str | None = None,
) -> dict[str, Any]:
    """Save a memory card, merging/updating if a near-duplicate already exists."""
    clean = content.strip()
    emb = await local_m4.get_embedding(clean)
    now = datetime.now(timezone.utc).isoformat()

    with get_db() as conn:
        if project_id:
            existing = conn.execute(
                "SELECT id, content, embedding_json FROM memories WHERE user_id = ? AND (project_id IS NULL OR project_id = ?)",
                (user_id, project_id),
            ).fetchall()
        else:
            existing = conn.execute(
                "SELECT id, content, embedding_json FROM memories WHERE user_id = ? AND project_id IS NULL",
                (user_id,),
            ).fetchall()

        for row in existing:
            old_emb = []
            try:
                old_emb = json.loads(row["embedding_json"])
            except Exception:
                pass
            sim = _cosine_sim(emb, old_emb) if emb and old_emb else _keyword_score(clean, row["content"])
            if sim >= 0.86 or row["content"].lower() == clean.lower():
                conn.execute(
                    "UPDATE memories SET content = ?, category = ?, embedding_json = ?, last_used_at = ? WHERE id = ?",
                    (clean, category, json.dumps(emb), now, row["id"]),
                )
                return {"id": row["id"], "category": category, "content": clean, "merged": True}

        mem_id = str(uuid.uuid4())
        conn.execute(
            """
            INSERT INTO memories (id, user_id, project_id, category, content, embedding_json, last_used_at, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (mem_id, user_id, project_id, category, clean, json.dumps(emb), now, now),
        )
    return {"id": mem_id, "category": category, "content": clean, "merged": False}


def list_memories(user_id: str, project_id: str | None = None) -> list[dict[str, Any]]:
    """List stored memory cards for UI inspection."""
    with get_db() as conn:
        if project_id:
            rows = conn.execute(
                "SELECT id, project_id, category, content, confidence, use_count, last_used_at "
                "FROM memories WHERE user_id = ? AND (project_id IS NULL OR project_id = ?) ORDER BY last_used_at DESC",
                (user_id, project_id),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT id, project_id, category, content, confidence, use_count, last_used_at "
                "FROM memories WHERE user_id = ? ORDER BY last_used_at DESC",
                (user_id,),
            ).fetchall()
    return [dict(r) for r in rows]


def delete_memory(user_id: str, memory_id: str) -> bool:
    """Delete a memory card."""
    with get_db() as conn:
        cur = conn.execute("DELETE FROM memories WHERE id = ? AND user_id = ?", (memory_id, user_id))
        return cur.rowcount > 0


async def synthesize_project_memory(user_id: str, project_id: str) -> str:
    """Distill project chats and memories into a compact, cache-friendly project brief ($0.00 on M4)."""
    with get_db() as conn:
        prow = conn.execute(
            "SELECT id, name, shared_memory FROM projects WHERE id = ? AND user_id = ?",
            (project_id, user_id),
        ).fetchone()
        if not prow:
            return ""
        mem_rows = conn.execute(
            """
            SELECT category, content
            FROM memories
            WHERE user_id = ? AND project_id = ?
            ORDER BY use_count DESC, last_used_at DESC
            LIMIT 15
            """,
            (user_id, project_id),
        ).fetchall()
        task_rows = conn.execute(
            """
            SELECT id, title, compacted_summary
            FROM tasks
            WHERE user_id = ? AND project_id = ?
            ORDER BY updated_at DESC
            LIMIT 6
            """,
            (user_id, project_id),
        ).fetchall()

        snippets: list[str] = []
        for t in task_rows:
            summary = (t["compacted_summary"] or "").strip()
            if summary:
                snippets.append(f"Chat '{t['title']}': {summary[:600]}")
            else:
                msg_rows = conn.execute(
                    """
                    SELECT content FROM messages
                    WHERE task_id = ? AND role = 'assistant' AND undone = 0
                    ORDER BY created_at DESC LIMIT 2
                    """,
                    (t["id"],),
                ).fetchall()
                if msg_rows:
                    joined = " | ".join((m["content"] or "")[:400].strip() for m in reversed(msg_rows))
                    snippets.append(f"Chat '{t['title']}': {joined}")

    mem_block = "\n".join(f"- [{m['category']}] {m['content']}" for m in mem_rows)
    chat_block = "\n".join(snippets)
    source_text = f"Project: {prow['name']}\n"
    if mem_block:
        source_text += f"\nProject Memories:\n{mem_block}\n"
    if chat_block:
        source_text += f"\nRecent Project Chats:\n{chat_block}\n"

    existing_brief = (prow["shared_memory"] or "").strip()
    if not mem_block and not chat_block:
        return existing_brief

    try:
        synthesized = await local_m4.compact_turns(existing_brief, source_text[:6000])
    except Exception:
        synthesized = existing_brief or source_text[:1200]

    clean_brief = (synthesized or existing_brief or source_text).strip()[:1200]
    with get_db() as conn:
        conn.execute(
            "UPDATE projects SET shared_memory = ? WHERE id = ? AND user_id = ?",
            (clean_brief, project_id, user_id),
        )
    return clean_brief
