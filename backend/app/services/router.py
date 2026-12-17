"""2-stage Auto-Router: deterministic rules + M4 Mac Mini classifier."""

from typing import Any

from ..db import get_all_settings
from ..providers import local_m4

CODE_HINTS = ("code", "bug", "fix", "refactor", "script", "test", "pytest", "docker", "git", "python", "react", "typescript")
IMAGE_HINTS = ("generate an image", "draw ", "diagram", "illustration", "logo", "picture of", "render an image")


async def route_prompt(
    prompt: str,
    requested_mode: str = "auto",
    has_project: bool = False,
    has_image_attachment: bool = False,
) -> dict[str, Any]:
    """Choose the execution tier and ordered failover model list."""
    settings = get_all_settings()
    tiers = settings.get("tiers", {})
    bias = int(settings.get("bias", 3))
    lower = prompt.lower()

    tier_name = requested_mode
    reason = "Manual selection"
    needs_web = False

    if requested_mode == "auto":
        if any(h in lower for h in IMAGE_HINTS):
            tier_name = "image"
            reason = "Image generation request"
        elif has_image_attachment:
            tier_name = "frontier" if bias >= 3 else "fast"
            reason = "Vision attachment"
        elif has_project or any(h in lower for h in CODE_HINTS):
            tier_name = "frontier"
            reason = "Project / coding task"
        else:
            classified = await local_m4.classify_intent(prompt, has_project=has_project, bias=bias)
            tier_name = classified.get("tier", "fast")
            needs_web = bool(classified.get("needs_web", False))
            reason = classified.get("reason", "Auto-routed")

    if tier_name not in tiers:
        tier_name = "fast"

    tier_cfg = tiers[tier_name]
    models = [tier_cfg["primary"], *tier_cfg.get("fallbacks", [])]

    return {
        "tier": tier_name,
        "models": models,
        "reason": reason,
        "needs_web": needs_web,
        "is_local": tier_name == "local",
    }
