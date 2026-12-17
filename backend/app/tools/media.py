"""Media generation, Canvas rendering, and internal dev-server port registry."""

from typing import Any

from ..providers import openrouter

# Maps task_id -> local dev server port inside the container for /preview/<task_id>/
ACTIVE_PREVIEW_PORTS: dict[str, int] = {}


def register_preview_port(task_id: str, port: int) -> str:
    ACTIVE_PREVIEW_PORTS[task_id] = int(port)
    return f"Live preview available at /preview/{task_id}/ (proxying localhost:{port})."


async def tool_generate_image(prompt: str) -> dict[str, Any]:
    return await openrouter.generate_image(prompt)
