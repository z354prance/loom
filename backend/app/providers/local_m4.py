"""OpenAI-compatible client for the 24GB M4 Mac Mini (Ollama / MLX)."""

import json
import time
from collections.abc import AsyncIterator
from typing import Any

import httpx

from ..db import get_all_settings


def _base_url(settings: dict) -> str:
    return (settings.get("local_url") or "http://localhost:11434/v1").rstrip("/")


async def check_health() -> dict[str, Any]:
    """Ping the M4 Mac Mini /models endpoint and measure latency."""
    settings = get_all_settings()
    url = f"{_base_url(settings)}/models"
    start = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=3.0) as client:
            resp = await client.get(url)
            resp.raise_for_status()
            ms = int((time.perf_counter() - start) * 1000)
            data = resp.json()
            models = [m.get("id") for m in data.get("data", []) if m.get("id")]
            return {
                "online": True,
                "latency_ms": ms,
                "model": settings.get("local_model", "qwen2.5:14b"),
                "available_models": models[:12],
            }
    except Exception as exc:
        return {
            "online": False,
            "latency_ms": None,
            "model": settings.get("local_model", "qwen2.5:14b"),
            "error": str(exc),
        }


async def chat_completion(
    messages: list[dict[str, Any]],
    model: str | None = None,
    temperature: float = 0.2,
    max_tokens: int = 1200,
    timeout: float = 45.0,
) -> dict[str, Any]:
    """Run a $0.00 chat completion on the M4 Mac Mini."""
    settings = get_all_settings()
    url = f"{_base_url(settings)}/chat/completions"
    payload = {
        "model": model or settings.get("local_model") or "qwen2.5:14b",
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
    }
    async with httpx.AsyncClient(timeout=timeout) as client:
        resp = await client.post(url, json=payload)
        resp.raise_for_status()
        data = resp.json()
        choice = data["choices"][0]["message"]
        return {
            "content": choice.get("content") or "",
            "model": data.get("model") or payload["model"],
            "usage": data.get("usage") or {},
            "cost_usd": 0.0,
        }


async def chat_completion_stream(
    messages: list[dict[str, Any]],
    model: str | None = None,
    temperature: float = 0.2,
    max_tokens: int = 1600,
    timeout: float = 60.0,
) -> AsyncIterator[dict[str, Any]]:
    """Stream tokens from the M4 Mac Mini OpenAI-compatible /v1 endpoint ($0.00)."""
    settings = get_all_settings()
    url = f"{_base_url(settings)}/chat/completions"
    chosen_model = model or settings.get("local_model") or "qwen2.5:14b"
    payload = {
        "model": chosen_model,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
        "stream": True,
    }
    full_text = ""
    async with httpx.AsyncClient(timeout=timeout) as client:
        async with client.stream("POST", url, json=payload) as resp:
            resp.raise_for_status()
            async for line in resp.aiter_lines():
                if not line or not line.startswith("data:"):
                    continue
                raw = line[5:].strip()
                if raw == "[DONE]":
                    break
                try:
                    chunk = json.loads(raw)
                except json.JSONDecodeError:
                    continue
                delta = ((chunk.get("choices") or [{}])[0].get("delta") or {}).get("content")
                if delta:
                    full_text += delta
                    yield {"type": "delta", "content": delta}
    yield {"type": "done", "content": full_text, "model": chosen_model, "cost_usd": 0.0}


async def get_embedding(text: str) -> list[float]:
    """Generate a vector embedding locally on the M4 Mac Mini."""
    settings = get_all_settings()
    url = f"{_base_url(settings)}/embeddings"
    payload = {
        "model": settings.get("embed_model") or "nomic-embed-text",
        "input": text[:4000],
    }
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.post(url, json=payload)
            resp.raise_for_status()
            data = resp.json()
            return data["data"][0]["embedding"]
    except Exception:
        return []


async def classify_intent(prompt: str, has_project: bool, bias: int = 3) -> dict[str, Any]:
    """Fast local intent classifier (~150ms, $0.00) returning routing tier."""
    system = (
        "You are an AI router. Classify the user prompt into one JSON object with keys: "
        '"tier" ("local" | "fast" | "frontier" | "reasoning" | "image"), '
        '"needs_web" (boolean), and "reason" (short 6-word string). '
        f"Bias level is {bias}/5 (1=prefer local/cheap, 5=prefer frontier quality). "
        f"Active project attached: {has_project}. Respond with ONLY valid JSON."
    )
    try:
        res = await chat_completion(
            [{"role": "system", "content": system}, {"role": "user", "content": prompt[:1500]}],
            temperature=0.0,
            max_tokens=120,
            timeout=6.0,
        )
        raw = res["content"].strip().strip("`")
        if raw.startswith("json"):
            raw = raw[4:].strip()
        parsed = json.loads(raw)
        if parsed.get("tier") in {"local", "fast", "frontier", "reasoning", "image"}:
            return parsed
    except Exception:
        pass
    return {"tier": "fast" if bias >= 3 else "local", "needs_web": False, "reason": "Fallback route"}


async def distill_text(label: str, raw_text: str) -> str:
    """Summarize verbose tool/log/web output locally for $0.00 before sending to OpenRouter."""
    prompt = (
        f"Distill this {label} output into a crisp, high-signal summary (max 25 lines). "
        "Preserve all exact file paths, error messages, line numbers, and key facts:\n\n"
        f"{raw_text[:18000]}"
    )
    try:
        res = await chat_completion(
            [{"role": "user", "content": prompt}],
            temperature=0.1,
            max_tokens=600,
            timeout=20.0,
        )
        if res["content"].strip():
            return f"[M4 Mini distilled {len(raw_text)} chars → {len(res['content'])} chars for $0.00]\n{res['content'].strip()}"
    except Exception:
        pass
    return raw_text[:5500] + "\n...[truncated; M4 Mini offline]"


async def compact_turns(previous_summary: str, turns_text: str) -> str:
    """Fold older conversation turns into a dense structured summary for $0.00."""
    prompt = (
        "Update the structured task summary by folding in the older conversation turns below. "
        "Keep it under 220 words with sections: Goal, Decisions, Files/Artifacts, Open Items.\n\n"
        f"PREVIOUS SUMMARY:\n{previous_summary or '(none)'}\n\n"
        f"OLDER TURNS TO FOLD IN:\n{turns_text[:16000]}"
    )
    try:
        res = await chat_completion(
            [{"role": "user", "content": prompt}],
            temperature=0.1,
            max_tokens=450,
            timeout=25.0,
        )
        if res["content"].strip():
            return res["content"].strip()
    except Exception:
        pass
    # Deterministic fallback if M4 Mini is offline
    combined = (previous_summary + "\n" + turns_text).strip()
    return combined[-1800:]


async def extract_memories(user_msg: str, assistant_msg: str) -> list[dict[str, str]]:
    """Extract reusable atomic facts/preferences from a completed turn for $0.00."""
    prompt = (
        "Extract 0 to 2 durable, reusable facts or user preferences from this exchange. "
        "Ignore one-off questions. Return ONLY a JSON array of objects with "
        '"category" ("preference" | "project" | "lesson" | "fact") and "content" (1 concise sentence). '
        "Return [] if nothing durable is worth remembering.\n\n"
        f"USER: {user_msg[:1200]}\nASSISTANT: {assistant_msg[:1500]}"
    )
    try:
        res = await chat_completion(
            [{"role": "user", "content": prompt}],
            temperature=0.0,
            max_tokens=220,
            timeout=12.0,
        )
        raw = res["content"].strip().strip("`")
        if raw.startswith("json"):
            raw = raw[4:].strip()
        items = json.loads(raw)
        if isinstance(items, list):
            return [
                {"category": str(i.get("category", "fact")), "content": str(i["content"]).strip()}
                for i in items
                if isinstance(i, dict) and i.get("content")
            ][:2]
    except Exception:
        pass
    return []


ALLOWED_IMAGE_MODELS = {
    "openai/gpt-5-image",
    "openai/gpt-5-image-mini",
    "black-forest-labs/flux.2-pro",
    "google/gemini-2.5-flash-image",
}
ALLOWED_ASPECT_RATIOS = {"1:1", "16:9", "9:16", "4:3", "3:4"}


def _heuristic_image_direction(prompt: str, bias: int) -> dict[str, Any]:
    low = prompt.lower()
    if any(k in low for k in ("wallpaper", "banner", "landscape", "widescreen", "16:9")):
        ratio = "16:9"
    elif any(k in low for k in ("phone", "vertical", "portrait", "poster", "story", "9:16")):
        ratio = "9:16"
    elif "4:3" in low:
        ratio = "4:3"
    elif "3:4" in low:
        ratio = "3:4"
    else:
        ratio = "1:1"

    if any(k in low for k in ("logo", "text", "typography", "poster", "diagram", "infographic", "ui", "mockup", "sign", "label")):
        model = "openai/gpt-5-image" if bias >= 3 else "openai/gpt-5-image-mini"
        reason = "Text/layout precision routed to GPT Image"
    elif any(k in low for k in ("photo", "photoreal", "realistic", "cinematic", "portrait", "camera", "dslr", "art", "painting", "render")):
        model = "black-forest-labs/flux.2-pro" if bias >= 3 else "google/gemini-2.5-flash-image"
        reason = "Photoreal/artistic scene routed to FLUX.2 Pro" if bias >= 3 else "Fast scene routed to Gemini Image"
    else:
        model = "google/gemini-2.5-flash-image"
        reason = "General concept routed to Gemini Image"

    return {
        "model": model,
        "aspect_ratio": ratio,
        "enhanced_prompt": prompt,
        "reason": reason,
    }


async def direct_image_prompt(prompt: str, bias: int = 3) -> dict[str, Any]:
    """Use M4 Mini ($0.00) to select the best image model, aspect ratio, and enhanced prompt."""
    fallback = _heuristic_image_direction(prompt, bias)
    system = (
        "You are an Image Generation Director. Given a user prompt, choose the best OpenRouter image model, "
        "aspect ratio, and rewrite the prompt for optimal visual quality. Return ONLY valid JSON with keys:\n"
        '- "model": one of ["openai/gpt-5-image", "openai/gpt-5-image-mini", "black-forest-labs/flux.2-pro", "google/gemini-2.5-flash-image"] '
        "(use openai/gpt-5-image for text/logos/UI/complex layouts, black-forest-labs/flux.2-pro for photorealism/cinematic/fine art, "
        f"google/gemini-2.5-flash-image or openai/gpt-5-image-mini for fast/cheap drafts; Cost/Quality bias={bias}/5).\n"
        '- "aspect_ratio": one of ["1:1", "16:9", "9:16", "4:3", "3:4"].\n'
        '- "enhanced_prompt": rich, model-tailored prompt preserving any exact quoted text and user constraints '
        "(if the user prompt is already >220 chars, lightly polish without over-rewriting).\n"
        '- "reason": concise 4-8 word explanation.'
    )
    try:
        res = await chat_completion(
            [{"role": "system", "content": system}, {"role": "user", "content": prompt[:2000]}],
            temperature=0.2,
            max_tokens=360,
            timeout=10.0,
        )
        raw = res["content"].strip().strip("`")
        if raw.startswith("json"):
            raw = raw[4:].strip()
        parsed = json.loads(raw)
        if isinstance(parsed, dict):
            model = str(parsed.get("model", "")).strip()
            ratio = str(parsed.get("aspect_ratio", "")).strip()
            enhanced = str(parsed.get("enhanced_prompt", "")).strip()
            reason = str(parsed.get("reason", "")).strip()
            return {
                "model": model if model in ALLOWED_IMAGE_MODELS else fallback["model"],
                "aspect_ratio": ratio if ratio in ALLOWED_ASPECT_RATIOS else fallback["aspect_ratio"],
                "enhanced_prompt": enhanced or fallback["enhanced_prompt"],
                "reason": reason or fallback["reason"],
            }
    except Exception:
        pass
    return fallback
