"""Workspace file, search, Git checkpoint, and shell command tools."""

import os
import shutil
import subprocess
from pathlib import Path
from typing import Any

DANGEROUS_PATTERNS = (
    "git push",
    "rm -rf",
    "rm -fr",
    "mkfs",
    "dd if=",
    "drop table",
    "drop database",
    "shutdown",
    "reboot",
)


def _safe_path(workspace_path: str, rel_path: str) -> Path:
    base = Path(workspace_path).resolve()
    target = (base / rel_path).resolve()
    if target != base and base not in target.parents:
        raise ValueError(f"Path '{rel_path}' escapes workspace boundary.")
    return target


def is_command_dangerous(command: str) -> bool:
    lower = command.lower()
    return any(pat in lower for pat in DANGEROUS_PATTERNS)


def ensure_git_repo(workspace_path: str) -> None:
    ws = Path(workspace_path)
    ws.mkdir(parents=True, exist_ok=True)
    if not (ws / ".git").exists() and shutil.which("git"):
        subprocess.run(["git", "init"], cwd=str(ws), capture_output=True, text=True)
        subprocess.run(["git", "config", "user.email", "loom@local"], cwd=str(ws), capture_output=True)
        subprocess.run(["git", "config", "user.name", "Loom"], cwd=str(ws), capture_output=True)


def git_checkpoint(workspace_path: str, message: str = "loom checkpoint") -> str:
    """Create a lightweight git commit checkpoint and return its SHA (or empty string)."""
    if not shutil.which("git"):
        return ""
    ensure_git_repo(workspace_path)
    subprocess.run(["git", "add", "-A"], cwd=workspace_path, capture_output=True)
    subprocess.run(["git", "commit", "-m", message, "--allow-empty"], cwd=workspace_path, capture_output=True)
    res = subprocess.run(["git", "rev-parse", "HEAD"], cwd=workspace_path, capture_output=True, text=True)
    return res.stdout.strip() if res.returncode == 0 else ""


def git_undo(workspace_path: str, target_sha: str) -> bool:
    """Reset workspace back to a previous checkpoint SHA."""
    if not target_sha or not shutil.which("git"):
        return False
    res = subprocess.run(["git", "reset", "--hard", target_sha], cwd=workspace_path, capture_output=True)
    return res.returncode == 0


def git_diff(workspace_path: str) -> str:
    """Return unified diff for the workspace."""
    if not shutil.which("git") or not (Path(workspace_path) / ".git").exists():
        return ""
    res = subprocess.run(["git", "diff", "HEAD~1", "HEAD"], cwd=workspace_path, capture_output=True, text=True)
    if res.returncode != 0 or not res.stdout.strip():
        res = subprocess.run(["git", "diff"], cwd=workspace_path, capture_output=True, text=True)
    return res.stdout.strip()


def read_file(workspace_path: str, path: str, start_line: int = 1, end_line: int = 200) -> str:
    target = _safe_path(workspace_path, path)
    if not target.exists() or not target.is_file():
        return f"Error: File '{path}' not found."
    lines = target.read_text(encoding="utf-8", errors="replace").splitlines()
    s = max(1, start_line)
    e = min(len(lines), end_line)
    numbered = [f"{idx}: {lines[idx - 1]}" for idx in range(s, e + 1)]
    return f"{path} (lines {s}-{e} of {len(lines)}):\n" + "\n".join(numbered)


def write_file(workspace_path: str, path: str, content: str) -> str:
    target = _safe_path(workspace_path, path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(content, encoding="utf-8")
    return f"Wrote {len(content)} bytes to {path}."


def edit_file(workspace_path: str, path: str, target_text: str, replacement_text: str) -> str:
    target = _safe_path(workspace_path, path)
    if not target.exists():
        return f"Error: File '{path}' not found."
    raw = target.read_text(encoding="utf-8", errors="replace")
    if target_text not in raw:
        return f"Error: Target snippet not found in '{path}'."
    updated = raw.replace(target_text, replacement_text, 1)
    target.write_text(updated, encoding="utf-8")
    return f"Edited {path} successfully."


def search_code(workspace_path: str, query: str) -> str:
    if shutil.which("rg"):
        res = subprocess.run(
            ["rg", "-n", "--max-count", "40", query, "."],
            cwd=workspace_path,
            capture_output=True,
            text=True,
            timeout=15,
        )
        return res.stdout.strip() or "No matches found."
    # Pure-Python fallback
    matches: list[str] = []
    ws = Path(workspace_path)
    for p in ws.rglob("*"):
        if p.is_file() and ".git" not in p.parts and "node_modules" not in p.parts:
            try:
                for idx, line in enumerate(p.read_text(encoding="utf-8", errors="ignore").splitlines(), 1):
                    if query in line:
                        matches.append(f"{p.relative_to(ws)}:{idx}: {line[:140]}")
                        if len(matches) >= 40:
                            return "\n".join(matches)
            except Exception:
                pass
    return "\n".join(matches) if matches else "No matches found."


def find_files(workspace_path: str, pattern: str = "*") -> str:
    ws = Path(workspace_path)
    files = [
        str(p.relative_to(ws))
        for p in ws.rglob(pattern)
        if p.is_file() and ".git" not in p.parts and "node_modules" not in p.parts
    ]
    return "\n".join(sorted(files)[:80]) or "No files found."


def run_command(workspace_path: str, command: str, github_token: str = "") -> dict[str, Any]:
    env = os.environ.copy()
    if github_token:
        env["GH_TOKEN"] = github_token
        env["GITHUB_TOKEN"] = github_token
    res = subprocess.run(
        command,
        shell=True,
        cwd=workspace_path,
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
    )
    output = (res.stdout or "") + ("\n" + res.stderr if res.stderr else "")
    return {
        "exit_code": res.returncode,
        "output": output.strip() or f"(exit {res.returncode}, no output)",
    }
