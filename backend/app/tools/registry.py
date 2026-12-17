"""Tool definitions and size-guarded dispatcher (M4 Mini distills huge outputs for $0)."""

import json
from typing import Any

from ..db import get_all_settings
from ..providers import local_m4
from ..services import mcp_client
from . import media, web, workspace

DISTILL_CHAR_THRESHOLD = 6000

TOOL_DEFINITIONS: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "read_file",
            "description": "Read a file in the task workspace with line numbers.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string"},
                    "start_line": {"type": "integer", "default": 1},
                    "end_line": {"type": "integer", "default": 200},
                },
                "required": ["path"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "edit_file",
            "description": "Apply a surgical search-and-replace edit to an existing file.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string"},
                    "target_text": {"type": "string"},
                    "replacement_text": {"type": "string"},
                },
                "required": ["path", "target_text", "replacement_text"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "write_file",
            "description": "Create or overwrite a file in the workspace.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string"},
                    "content": {"type": "string"},
                },
                "required": ["path", "content"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "search_code",
            "description": "Search code in the workspace using ripgrep.",
            "parameters": {
                "type": "object",
                "properties": {"query": {"type": "string"}},
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "find_files",
            "description": "List files in the workspace matching a glob pattern.",
            "parameters": {
                "type": "object",
                "properties": {"pattern": {"type": "string", "default": "*"}},
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "run_command",
            "description": "Run a shell command in the workspace (Python, Node, Git, gh, pytest, etc.).",
            "parameters": {
                "type": "object",
                "properties": {"command": {"type": "string"}},
                "required": ["command"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "web_search",
            "description": "Search the web for current information.",
            "parameters": {
                "type": "object",
                "properties": {"query": {"type": "string"}},
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "fetch_url",
            "description": "Fetch a URL and return clean readable text.",
            "parameters": {
                "type": "object",
                "properties": {"url": {"type": "string"}},
                "required": ["url"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "browse_page",
            "description": "Open a JS-rendered webpage in headless Chromium and optionally take a screenshot.",
            "parameters": {
                "type": "object",
                "properties": {
                    "url": {"type": "string"},
                    "screenshot_name": {"type": "string", "default": ""},
                },
                "required": ["url"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "read_document",
            "description": "Read a PDF, CSV, JSON, or text document.",
            "parameters": {
                "type": "object",
                "properties": {"file_path": {"type": "string"}},
                "required": ["file_path"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "generate_image",
            "description": "Generate an image and display it in the Canvas.",
            "parameters": {
                "type": "object",
                "properties": {"prompt": {"type": "string"}},
                "required": ["prompt"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "render_canvas",
            "description": "Display HTML, SVG, Mermaid, or Markdown content in the right-hand Canvas.",
            "parameters": {
                "type": "object",
                "properties": {
                    "title": {"type": "string"},
                    "kind": {"type": "string", "enum": ["html", "markdown", "code"]},
                    "content": {"type": "string"},
                },
                "required": ["title", "kind", "content"],
            },
        },
    },
]


def get_all_tool_definitions() -> list[dict[str, Any]]:
    """Return built-in tools plus any enabled MCP server tools."""
    return TOOL_DEFINITIONS + mcp_client.get_cached_openai_tools()


async def execute_tool(
    name: str,
    arguments_json: str,
    task_id: str,
    workspace_path: str,
) -> dict[str, Any]:
    """Execute a tool call, guarding against oversized outputs via M4 Mini distillation."""
    try:
        args = json.loads(arguments_json) if arguments_json else {}
    except json.JSONDecodeError:
        args = {}

    settings = get_all_settings()
    canvas_update: dict[str, Any] | None = None
    requires_approval: dict[str, Any] | None = None
    extra_cost = 0.0

    if name == "read_file":
        raw_out = workspace.read_file(workspace_path, args["path"], args.get("start_line", 1), args.get("end_line", 200))
    elif name == "write_file":
        raw_out = workspace.write_file(workspace_path, args["path"], args["content"])
        canvas_update = {"type": "code", "path": args["path"], "diff": workspace.git_diff(workspace_path)}
    elif name == "edit_file":
        raw_out = workspace.edit_file(workspace_path, args["path"], args["target_text"], args["replacement_text"])
        canvas_update = {"type": "code", "path": args["path"], "diff": workspace.git_diff(workspace_path)}
    elif name == "search_code":
        raw_out = workspace.search_code(workspace_path, args["query"])
    elif name == "find_files":
        raw_out = workspace.find_files(workspace_path, args.get("pattern", "*"))
    elif name == "run_command":
        cmd = args["command"]
        if workspace.is_command_dangerous(cmd):
            requires_approval = {"type": "command", "command": cmd, "status": "pending"}
            raw_out = f"Command '{cmd}' requires user approval before execution."
        else:
            res = workspace.run_command(workspace_path, cmd, github_token=settings.get("github_token", ""))
            raw_out = f"Exit {res['exit_code']}:\n{res['output']}"
            canvas_update = {"type": "terminal", "command": cmd, "output": res["output"], "exit_code": res["exit_code"]}
    elif name == "web_search":
        raw_out = await web.web_search(args["query"])
    elif name == "fetch_url":
        raw_out = await web.fetch_url(args["url"])
    elif name == "browse_page":
        raw_out = await web.browse_page(args["url"], args.get("screenshot_name", ""))
    elif name == "read_document":
        raw_out = web.read_document(workspace_path, args["file_path"])
    elif name == "generate_image":
        res = await media.tool_generate_image(args["prompt"])
        extra_cost = res.get("cost_usd", 0.0)
        files = res.get("files", [])
        raw_out = f"Generated {len(files)} image(s) with {res.get('model', 'image model')}: {', '.join(files)}"
        if files:
            canvas_update = {
                "type": "image",
                "file": files[0],
                "prompt": args["prompt"],
                "enhanced_prompt": res.get("enhanced_prompt", args["prompt"]),
                "aspect_ratio": res.get("aspect_ratio", "1:1"),
                "model": res.get("model", ""),
                "reason": res.get("director_reason", ""),
            }
    elif name == "render_canvas":
        raw_out = f"Rendered '{args['title']}' in Canvas."
        canvas_update = {"type": args["kind"], "title": args["title"], "content": args["content"]}
    elif name.startswith("mcp__"):
        raw_out = await mcp_client.call_mcp_tool(name, args)
    else:
        raw_out = f"Unknown tool: {name}"

    llm_out = raw_out
    if len(raw_out) > DISTILL_CHAR_THRESHOLD:
        llm_out = await local_m4.distill_text(name, raw_out)

    return {
        "name": name,
        "raw_output": raw_out,
        "llm_output": llm_out,
        "canvas_update": canvas_update,
        "requires_approval": requires_approval,
        "extra_cost": extra_cost,
    }
