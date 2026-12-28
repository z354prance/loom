# Loom Artifact & File Viewing API

Loom provides a **strictly read-only** viewer for files and artifacts created by Hermes on the same Mac mini. No edits, moves, deletes, or chmod operations are exposed.

## Authentication

- **Browser UI:** valid `loom_session` HttpOnly cookie.
- **Agent / Hermes API (`GET /api/capabilities`, `POST /api/artifacts`, `GET /api/tasks/{task_id}/artifacts`):** either `loom_session` cookie or `Authorization: Bearer <token>` matching `LOOM_ARTIFACT_TOKEN` (env) or Loom's configured `hermes_api_key`.
- All unauthenticated requests return `401 {"detail": "Not authenticated"}`.

## Endpoints

### `GET /api/capabilities`
Discover what this Loom build supports before emitting markers or uploading artifacts:

```json
{
  "inline_images": true,
  "inline_image_extensions": [".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"],
  "allowed_roots": ["/Users/jerrybrewer/Obsidian/vault", "/Users/jerrybrewer/.hermes"],
  "max_file_bytes": 5242880,
  "max_session_artifacts": 50,
  "html_sandbox": true,
  "artifact_handoff": true,
  "read_only": true
}
```

### `POST /api/artifacts`
Explicit artifact handoff tied to a Loom chat session (newest first in UI). Provide **exactly one** of `path`, `content`, or `content_base64`:

```json
{
  "session_id": "loom-<task_id>",
  "title": "Dashboard Mockup",
  "content_type": "text/html",
  "path": "/Users/jerrybrewer/Obsidian/vault/homepage/sketch.html"
}
```

Returns metadata including `id`, `viewer_kind`, `content_type`, `size_bytes`, `created_at`, and `raw_url`.

- Per-file cap: **5 MB** (`413` if exceeded).
- Per-session cap: **50 artifacts** (`429` if exceeded).
- Read timeout: **5 seconds** (`504` on timeout).

### `GET /api/tasks/{task_id}/artifacts`
Lists artifacts for a session, newest first (`created_at DESC`).

### `GET /api/fs/meta?path=<abs_path>`
Validates `<abs_path>`, sniffs content type from bytes (never trusting extension alone), and returns viewer metadata plus `text` preview (for `markdown`, `text`, and `html` up to 1 MB).

### `GET /api/fs/raw?path=<abs_path>&inline_image=0|1`
Streams validated bytes with `X-Content-Type-Options: nosniff`.
- Unknown/binary types serve with `Content-Disposition: attachment`.
- HTML artifacts serve with `Content-Security-Policy: sandbox allow-scripts` (no `allow-same-origin`).
- When `inline_image=1`, non-image bytes return `415`.

## Security Guarantees

1. **Allowlist only:** Obsidian vault + explicit `artifact_extra_roots` in `[config]` (default: `~/.hermes`).
2. **Traversal & symlink protection:** rejects `..` before resolution, canonicalizes real path, and re-validates containment inside allowed roots after symlink resolution.
3. **Credential blocklist:** refuses `.env`, `*.env`, `.env.*`, `credentials`, `secret`, `id_*`, `*.pem`, `*.key`, `.ssh`, `.aws`, `.gnupg`, `.netrc` both before and after symlink resolution.
4. **No content logging:** logs record paths, sizes, and content types only.
5. **Obsidian vault pane unchanged:** `/api/obsidian/*` continues to work identically.
