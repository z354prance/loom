# Stage 1: Build React + Vite Precision Cockpit frontend
FROM node:22-slim AS frontend-builder
WORKDIR /build
COPY frontend/package.json frontend/package-lock.json* ./
RUN npm install
COPY frontend/ ./
RUN npm run build

# Stage 2: Single-container Loom runtime (FastAPI + Toolbelt + Playwright Chromium)
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    LOOM_DATA_DIR=/data \
    LOOM_STATIC_DIR=/app/static \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

RUN apt-get update && apt-get install -y --no-install-recommends \
    git \
    ripgrep \
    fd-find \
    curl \
    jq \
    ffmpeg \
    ca-certificates \
    gnupg \
    nodejs \
    npm \
    && ln -sf /usr/bin/fdfind /usr/local/bin/fd \
    && mkdir -p /etc/apt/keyrings \
    && curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg | dd of=/etc/apt/keyrings/githubcli-archive-keyring.gpg \
    && chmod go+r /etc/apt/keyrings/githubcli-archive-keyring.gpg \
    && echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" > /etc/apt/sources.list.d/github-cli.list \
    && apt-get update && apt-get install -y --no-install-recommends gh \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt \
    && playwright install chromium \
    && playwright install-deps chromium

COPY backend/ ./backend/
COPY --from=frontend-builder /build/dist ./static

RUN mkdir -p /data/projects /data/workspaces /data/media

VOLUME ["/data"]
EXPOSE 8484

WORKDIR /app/backend
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8484"]
