# Loom

**Loom** is a single-container AI harness built for **Unraid + M4 Mac Mini + OpenRouter**:
- **Live Credits & Per-Task Spend:** Tracks your OpenRouter pre-paid balance and exact per-turn / per-task cost (including prompt-cache savings).
- **Zero-Bloat Context & Memory:** Your 24GB M4 Mac Mini handles `$0.00` intent routing, background compaction, semantic memory extraction, and large tool-output distillation.
- **All-Rounder Toolbelt:** Projects (Git repos + `gh` CLI), Quick Tasks (scratchpad), surgical code edits, `ripgrep`, Playwright headless Chromium, PDF/document parsing, image generation, and live `/preview/<task_id>/` app previews.
- **Built-In Auth:** First-run admin setup with scrypt password hashing and `HttpOnly` session cookies.

---

## Deploy on Unraid (Terminal Commands)

SSH into your Unraid server (or open the Unraid Web Terminal) and run:

```bash
# 1. Clone your Loom repository
mkdir -p /mnt/user/appdata/loom-src
cd /mnt/user/appdata/loom-src
git clone https://github.com/z354prance/loom.git .

# 2. Build the single Docker container (includes React UI, FastAPI, Git, Node, Python, Playwright/Chromium)
docker build -t loom:latest .

# 3. Install the Unraid Docker template
mkdir -p /boot/config/plugins/dockerMan/templates-user
cp unraid/loom.xml /boot/config/plugins/dockerMan/templates-user/my-loom.xml
```

Then in the **Unraid Web UI → Docker → Add Container**:
1. Select the **`loom`** template from the **Template** dropdown.
2. Adjust `/mnt/user/appdata/loom` (ideally on an NVMe cache pool) and port `8484` if needed.
3. Click **Apply** and open `http://<UNRAID_IP>:8484`.

### Or Run Directly from Terminal

```bash
docker run -d \
  --name loom \
  --restart unless-stopped \
  -p 8484:8484 \
  -v /mnt/user/appdata/loom:/data \
  -e TZ=America/Chicago \
  loom:latest
```

### Updating Later

```bash
cd /mnt/user/appdata/loom-src
git pull
docker build -t loom:latest .
docker stop loom && docker rm loom
# Then re-apply from Unraid Docker tab (or re-run docker run)
```
