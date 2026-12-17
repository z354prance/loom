"""Tool definitions and size-guarded dispatcher (M4 Mini distills huge outputs for $0)."""

import json
from typing import Any

from ..db import get_all_settings
from ..providers import local_m4, openrouter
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
    {
        "type": "function",
        "function": {
            "name": "delegate_subagent",
            "description": "Delegate a focused subtask (code audit, research, log analysis) to an isolated worker agent and get back a concise summary.",
            "parameters": {
                "type": "object",
                "properties": {
                    "role": {"type": "string", "description": "Short worker role, e.g. Code Auditor or Web Researcher"},
                    "task": {"type": "string", "description": "Clear, self-contained instructions for the subagent"},
                    "tier": {"type": "string", "enum": ["local", "fast", "frontier"], "default": "local"},
                },
                "required": ["role", "task"],
            },
        },
    },
]

WORKSPACE_TOOLS = {"read_file", "edit_file", "write_file", "search_code", "find_files", "run_command", "render_canvas", "delegate_subagent"}
WEB_TOOLS = {"web_search", "fetch_url", "browse_page", "read_document", "render_canvas", "delegate_subagent"}
SUBAGENT_READ_TOOLS = {"read_file", "search_code", "find_files", "web_search", "fetch_url", "read_document"}


def get_all_tool_definitions(tool_group: str = "all", allow_subagents: bool = True) -> list[dict[str, Any]]:
    """Return built-in tools (filtered by agent tool_group) plus enabled MCP server tools."""
    if tool_group == "none":
        return []
    tools = list(TOOL_DEFINITIONS)
    if tool_group == "workspace":
        tools = [t for t in tools if t["function"]["name"] in WORKSPACE_TOOLS]
    elif tool_group == "web":
        tools = [t for t in tools if t["function"]["name"] in WEB_TOOLS]
    if not allow_subagents:
        tools = [t for t in tools if t["function"]["name"] != "delegate_subagent"]
    if tool_group == "all":
        tools = tools + mcp_client.get_cached_openai_tools()
    return tools


async def _run_subagent(role: str, task_prompt: str, tier: str, workspace_path: str) -> tuple[str, float]:
    """Run a clean, isolated subagent turn and return (summary_text, cost_usd)."""
    sys_msg = (
        f"You are a focused subagent ({role}) helping Loom. "
        "Complete the delegated task concisely and return only high-signal findings."
    )
    messages: list[dict[str, Any]] = [
        {"role": "system", "content": sys_msg},
        {"role": "user", "content": task_prompt},
    ]

    if tier == "local":
        try:
            res = await local_m4.chat_completion(messages, max_tokens=1000, timeout=35.0)
            return f"[Subagent: {role} · M4 Local ({res['model']}) · $0.0000]\n{res['content']}", 0.0
        except Exception:
            tier = "fast"

    settings = get_all_settings()
    tiers = settings.get("tiers", {})
    tcfg = tiers.get(tier, tiers.get("fast", {}))
    models = [tcfg.get("primary") or "google/gemini-2.5-flash", *(tcfg.get("fallbacks") or [])]
    read_tools = [t for t in TOOL_DEFINITIONS if t["function"]["name"] in SUBAGENT_READ_TOOLS]

    total_cost = 0.0
    last_model = models[0]
    final_text = ""

    for _ in range(3):
        res = await openrouter.chat_completion_with_failover(models=models, messages=messages, tools=read_tools, max_tokens=1400)
        total_cost += float(res.get("cost_usd", 0.0))
        last_model = res.get("model", last_model)
        tool_calls = res.get("tool_calls") or []
        if not tool_calls:
            final_text = res.get("content", "")
            break
        messages.append({"role": "assistant", "content": res.get("content") or "", "tool_calls": tool_calls})
        for tc in tool_calls:
            fn = tc.get("function") or {}
            t_res = await execute_tool(fn.get("name", ""), fn.get("arguments", "{}"), task_id="subagent", workspace_path=workspace_path)
            total_cost += float(t_res.get("extra_cost", 0.0))
            messages.append({"role": "tool", "tool_call_id": tc.get("id", "sub"), "content": t_res["llm_output"]})

    return f"[Subagent: {role} · {last_model.split('/')[-1]} · ${total_cost:.4f}]\n{final_text or 'Completed.'}", total_cost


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
    elif name == "delegate_subagent":
        raw_out, extra_cost = await _run_subagent(
            role=args.get("role", "Worker"),
            task_prompt=args.get("task", ""),
            tier=args.get("tier", "local"),
            workspace_path=workspace_path,
        )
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
