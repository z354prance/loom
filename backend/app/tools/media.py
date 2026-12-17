"""Media generation, Canvas rendering, and internal dev-server port registry."""

from typing import Any

from ..db import get_all_settings
from ..providers import local_m4, openrouter

# Maps task_id -> local dev server port inside the container for /preview/<task_id>/
ACTIVE_PREVIEW_PORTS: dict[str, int] = {}


def register_preview_port(task_id: str, port: int) -> str:
    ACTIVE_PREVIEW_PORTS[task_id] = int(port)
    return f"Live preview available at /preview/{task_id}/ (proxying localhost:{port})."


async def tool_generate_image(prompt: str, model: str | None = None) -> dict[str, Any]:
    settings = get_all_settings()
    if settings.get("image_director_enabled", True) and model is None:
        directed = await local_m4.direct_image_prompt(prompt, bias=int(settings.get("bias", 3)))
        res = await openrouter.generate_image(
            directed["enhanced_prompt"],
            model=directed["model"],
            aspect_ratio=directed["aspect_ratio"],
        )
        res["original_prompt"] = prompt
        res["enhanced_prompt"] = directed["enhanced_prompt"]
        res["aspect_ratio"] = directed["aspect_ratio"]
        res["director_reason"] = directed["reason"]
        return res

    res = await openrouter.generate_image(prompt, model=model)
    res["original_prompt"] = prompt
    res["enhanced_prompt"] = prompt
    res["aspect_ratio"] = "1:1"
    res["director_reason"] = ""
    return res
