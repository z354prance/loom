# Loom

**Loom** is a self-hosted AI chat & workspace harness running **natively on an M4 Mac mini** (`uvicorn` on port `8484`), backed by Hermes Agent, Hindsight, oMLX, and a local Obsidian vault.

- **Detached Runs & Prompt Queue:** Turns run in the background so refreshing never interrupts Hermes; queue your next prompt while the current one runs, plus `[edit]`, `[regen]`, and `[fork]` (model routing stays automatic).
- **Built-In Knowledge & Read-Only Artifacts:** In-app Obsidian vault browser/editor, Hindsight memory explorer, and a strict read-only artifact/file viewer (`docs/ARTIFACTS_API.md`) with inline `MEDIA:` images, clickable paths, and sandboxed HTML previews.
- **Live Credits & Spend Tracking:** Tracks OpenRouter balance, per-turn cost, and prompt-cache savings.
- **Run-Finished Awareness:** Global `N running` indicator, sidebar unread dots, optional browser notifications, and webhook firing on completion.
- **Built-In Auth & Security:** First-run admin setup with scrypt password hashing, `HttpOnly` `SameSite=Lax` cookies, CSRF checks on mutating API routes, and localhost/LAN-only `/preview` upstreams.

---

## Native Mac mini Endpoints (Default)

| Service | Default Address |
| :--- | :--- |
| Loom Web UI & API | `http://127.0.0.1:8484` (`com.loom.server` LaunchAgent) |
| Hermes Agent API | `http://127.0.0.1:8642/v1` |
| Hindsight REST API | `http://127.0.0.1:8888` (bank `personal`) |
| Local Model (oMLX) | `http://127.0.0.1:8000/v1` (`Qwen3.5-9B-8bit`) |
| Obsidian Vault | `/Users/jerrybrewer/Obsidian/vault` |

---

## Running & Updating on the Mac mini

```bash
cd ~/loom && git pull && npm --prefix frontend run build && launchctl kickstart -k gui/$(id -u)/com.loom.server
```

---

## Running Tests

```bash
cd ~/loom && .venv/bin/python -m unittest discover -s backend/tests -v
```

---

## Optional: Docker / Unraid Container

Loom also keeps an optional container template at `unraid/loom.xml` if you ever want to run it inside Docker instead of natively on macOS.

```bash
docker run -d \
  --name loom \
  --restart unless-stopped \
  -p 8484:8484 \
  -v /path/to/loom-data:/data \
  -e TZ=America/Chicago \
  ghcr.io/z354prance/loom:latest
```
