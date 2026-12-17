"""Workspace file, search, Git checkpoint, and shell command tools."""

import os
import re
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


def git_status_summary(workspace_path: str) -> dict[str, Any]:
    """Return branch, branches, dirty files, recent commits, and working diff."""
    if not shutil.which("git") or not (Path(workspace_path) / ".git").exists():
        return {
            "is_repo": False,
            "branch": "",
            "branches": [],
            "dirty_files": [],
            "recent_commits": [],
            "diff": "",
        }

    branch_res = subprocess.run(
        ["git", "rev-parse", "--abbrev-ref", "HEAD"],
        cwd=workspace_path,
        capture_output=True,
        text=True,
    )
    branch = branch_res.stdout.strip() if branch_res.returncode == 0 and branch_res.stdout.strip() != "HEAD" else "main"

    branches_res = subprocess.run(
        ["git", "branch", "--format=%(refname:short)"],
        cwd=workspace_path,
        capture_output=True,
        text=True,
    )
    branches = [b.strip() for b in branches_res.stdout.splitlines() if b.strip()] if branches_res.returncode == 0 else []
    if branch and branch not in branches:
        branches.insert(0, branch)

    status_res = subprocess.run(
        ["git", "status", "--short"],
        cwd=workspace_path,
        capture_output=True,
        text=True,
    )
    dirty_files = [line for line in status_res.stdout.splitlines() if line.strip()] if status_res.returncode == 0 else []

    log_res = subprocess.run(
        ["git", "log", "-n", "8", "--pretty=format:%h|%s|%cr"],
        cwd=workspace_path,
        capture_output=True,
        text=True,
    )
    recent_commits = []
    if log_res.returncode == 0:
        for line in log_res.stdout.splitlines():
            parts = line.split("|", 2)
            if len(parts) == 3:
                recent_commits.append({"sha": parts[0], "message": parts[1], "when": parts[2]})

    diff_res = subprocess.run(["git", "diff"], cwd=workspace_path, capture_output=True, text=True)
    diff = diff_res.stdout[:12000] if diff_res.returncode == 0 else ""

    return {
        "is_repo": True,
        "branch": branch,
        "branches": branches,
        "dirty_files": dirty_files,
        "recent_commits": recent_commits,
        "diff": diff,
    }


def git_commit(workspace_path: str, message: str) -> dict[str, Any]:
    """Stage all changes and create a git commit."""
    if not shutil.which("git"):
        return {"ok": False, "output": "git is not installed in container"}
    clean_message = message.strip()
    if not clean_message:
        return {"ok": False, "output": "Commit message cannot be empty"}
    ensure_git_repo(workspace_path)
    subprocess.run(["git", "add", "-A"], cwd=workspace_path, capture_output=True, text=True)
    res = subprocess.run(
        ["git", "commit", "-m", clean_message],
        cwd=workspace_path,
        capture_output=True,
        text=True,
    )
    output = ((res.stdout or "") + ("\n" + res.stderr if res.stderr else "")).strip()
    return {"ok": res.returncode == 0, "output": output}


def git_checkout(workspace_path: str, branch: str, create: bool = False) -> dict[str, Any]:
    """Switch to an existing branch or create and switch to a new branch."""
    if not shutil.which("git") or not (Path(workspace_path) / ".git").exists():
        return {"ok": False, "output": "Workspace is not a git repository"}
    clean = branch.strip()
    if not re.fullmatch(r"[A-Za-z0-9._/-]{1,80}", clean) or clean.startswith("-") or ".." in clean:
        return {"ok": False, "output": "Invalid branch name"}
    cmd = ["git", "checkout", "-b", clean] if create else ["git", "checkout", clean]
    res = subprocess.run(cmd, cwd=workspace_path, capture_output=True, text=True)
    output = ((res.stdout or "") + ("\n" + res.stderr if res.stderr else "")).strip()
    return {"ok": res.returncode == 0, "output": output}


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
