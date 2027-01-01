"""Strict read-only filesystem allowlist, symlink/traversal validation, credential guard, and content sniffer."""

import asyncio
import ipaddress
import logging
import os
from pathlib import Path
from urllib.parse import urlparse

from fastapi import HTTPException

from ..config import (
    ARTIFACT_MAX_FILE_BYTES,
    ARTIFACT_READ_TIMEOUT_S,
    DEFAULT_ARTIFACT_EXTRA_ROOTS,
    DEFAULT_OBSIDIAN_VAULT_PATH,
)
from ..db import get_all_settings

logger = logging.getLogger("loom.file_policy")

INLINE_IMAGE_EXTS = (".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp")
_TEXT_SNIFF_BYTES = 8192
_SENSITIVE_DIRS = {".ssh", ".aws", ".gnupg", ".netrc"}


def get_allowed_roots() -> list[Path]:
    """Return canonicalized, de-duplicated allowlisted roots (vault + explicit extra roots)."""
    settings = get_all_settings()
    vault_raw = str(settings.get("obsidian_vault_path") or DEFAULT_OBSIDIAN_VAULT_PATH).strip()
    extras_raw = settings.get("artifact_extra_roots")
    if isinstance(extras_raw, str):
        extras = [p.strip() for p in extras_raw.split(",") if p.strip()]
    elif isinstance(extras_raw, list):
        extras = [str(p).strip() for p in extras_raw if str(p).strip()]
    else:
        extras = list(DEFAULT_ARTIFACT_EXTRA_ROOTS)

    roots: list[Path] = []
    seen: set[str] = set()
    for raw in [vault_raw, *extras]:
        if not raw:
            continue
        try:
            resolved = Path(raw).expanduser().resolve()
        except OSError:
            continue
        key = str(resolved)
        if key not in seen:
            seen.add(key)
            roots.append(resolved)
    return roots


def is_credential_path(path_str: str) -> bool:
    """Block credential-shaped paths (.env, credentials, id_*, *.pem, *.key, secret, .ssh, etc.)."""
    normalized = path_str.replace("\\", "/")
    parts = [p.lower() for p in normalized.split("/") if p]
    if not parts:
        return False

    for seg in parts:
        if seg in _SENSITIVE_DIRS:
            return True
        if seg == ".env" or seg.startswith(".env.") or seg.endswith(".env"):
            return True
        if "credentials" in seg or "secret" in seg:
            return True

    filename = parts[-1]
    if filename.startswith("id_"):
        return True
    if filename.endswith(".pem") or filename.endswith(".key"):
        return True
    return False


def validate_path_strict(raw_path: str, allow_dir: bool = False) -> Path:
    """Validate an absolute path strictly read-only: reject .., credentials, symlink escapes, and oversized files."""
    if not raw_path or "\x00" in raw_path:
        raise HTTPException(status_code=400, detail="Invalid file path")

    cleaned = raw_path.strip()
    is_abs = cleaned.startswith("/") or os.path.isabs(cleaned)
    if not is_abs:
        raise HTTPException(status_code=400, detail="Only absolute paths are allowed")

    # C3: Reject '..' segments BEFORE symlink resolution
    raw_parts = cleaned.replace("\\", "/").split("/")
    if ".." in raw_parts:
        raise HTTPException(status_code=403, detail="Access refused: path traversal ('..') is not allowed")

    # C6: Refuse credential-shaped paths BEFORE resolution
    if is_credential_path(cleaned):
        raise HTTPException(
            status_code=403,
            detail="Access refused: credential-shaped path (.env, credentials, id_*, *.pem, *.key, secret) is blocked for security",
        )

    candidate = Path(cleaned)
    try:
        resolved = candidate.resolve(strict=True)
    except FileNotFoundError:
        # Check if it's a dangling symlink whose target is credential-shaped or outside roots
        if candidate.is_symlink():
            raise HTTPException(status_code=403, detail="Access refused: dangling or blocked symlink")
        raise HTTPException(status_code=404, detail="File not found")
    except PermissionError:
        raise HTTPException(status_code=403, detail="Access refused: permission denied")
    except OSError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid path: {exc}")

    # C6: Re-check credential patterns AFTER resolution (catches symlinks pointing at secrets)
    if is_credential_path(str(resolved)):
        raise HTTPException(
            status_code=403,
            detail="Access refused: credential-shaped target (.env, credentials, id_*, *.pem, *.key, secret) is blocked for security",
        )

    # C1 + C3: Canonical allowlist containment check AFTER resolution
    allowed_roots = get_allowed_roots()
    if not any(resolved == root or root in resolved.parents for root in allowed_roots):
        raise HTTPException(
            status_code=403,
            detail="Access refused: path is outside Loom's allowed read-only roots",
        )

    if allow_dir and resolved.is_dir():
        return resolved

    if not resolved.is_file():
        raise HTTPException(status_code=400, detail="Path is not a regular file")

    try:
        st = resolved.stat()
    except OSError as exc:
        raise HTTPException(status_code=500, detail=f"Could not stat file: {exc}")

    if st.st_size > ARTIFACT_MAX_FILE_BYTES:
        mb = ARTIFACT_MAX_FILE_BYTES / (1024 * 1024)
        raise HTTPException(status_code=413, detail=f"File exceeds maximum allowed size ({mb:.0f} MB)")

    return resolved


def sniff_content(data: bytes, filename: str = "") -> tuple[str, str]:
    """Sniff content type from bytes (never trusting extension alone). Returns (content_type, viewer_kind)."""
    head = data[:64]

    # Magic bytes for supported inline images
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return ("image/png", "image")
    if head.startswith(b"\xff\xd8\xff"):
        return ("image/jpeg", "image")
    if head.startswith((b"GIF87a", b"GIF89a")):
        return ("image/gif", "image")
    if len(head) >= 12 and head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return ("image/webp", "image")
    if head.startswith(b"BM") and len(data) >= 14:
        return ("image/bmp", "image")

    # PDF magic bytes
    if head.startswith(b"%PDF-"):
        return ("application/pdf", "pdf")

    # Check if payload is likely UTF-8 text (no NUL bytes in prefix)
    sample = data[:_TEXT_SNIFF_BYTES]
    if b"\x00" not in sample:
        try:
            text = sample.decode("utf-8")
        except UnicodeDecodeError:
            return ("application/octet-stream", "download")

        ext = Path(filename).suffix.lower() if filename else ""
        stripped = text.lstrip().lower()
        if stripped.startswith(("<!doctype html", "<html")):
            return ("text/html; charset=utf-8", "html")
        if ext in {".html", ".htm"} and any(tag in stripped for tag in ("<html", "<body", "<head", "<div", "<script")):
            return ("text/html; charset=utf-8", "html")
        if ext in {".md", ".markdown"}:
            return ("text/markdown; charset=utf-8", "markdown")
        return ("text/plain; charset=utf-8", "text")

    return ("application/octet-stream", "download")


def _read_bounded_sync(path: Path, max_bytes: int) -> bytes:
    with path.open("rb") as fh:
        data = fh.read(max_bytes + 1)
    if len(data) > max_bytes:
        mb = max_bytes / (1024 * 1024)
        raise HTTPException(status_code=413, detail=f"File exceeds maximum allowed size ({mb:.0f} MB)")
    return data


async def read_file_bounded(
    path: Path,
    max_bytes: int = ARTIFACT_MAX_FILE_BYTES,
    timeout_s: float = ARTIFACT_READ_TIMEOUT_S,
) -> bytes:
    """Read file bytes with size cap and timeout. Never logs file contents."""
    try:
        return await asyncio.wait_for(
            asyncio.to_thread(_read_bounded_sync, path, max_bytes),
            timeout=timeout_s,
        )
    except HTTPException:
        raise
    except asyncio.TimeoutError:
        raise HTTPException(status_code=504, detail="Timed out reading file")
    except PermissionError:
        raise HTTPException(status_code=403, detail="Access refused: permission denied")
    except OSError as exc:
        logger.warning("file read failed path=%s err=%s", path, type(exc).__name__)
        raise HTTPException(status_code=500, detail=f"Could not read file: {exc}")


def is_private_or_loopback_url(url: str) -> bool:
    """Allow only http(s) URLs targeting localhost, .local, loopback, or RFC1918 private IPs."""
    try:
        parsed = urlparse(url)
    except Exception:
        return False
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        return False
    host = parsed.hostname.lower().strip("[]")
    if host == "localhost" or host.endswith(".local"):
        return True
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return False
    if ip.is_link_local or ip.is_multicast or ip.is_unspecified:
        return False
    return bool(ip.is_loopback or ip.is_private)
