"""Web search, URL fetch, Playwright headless Chromium browser, and document reader."""

from pathlib import Path
from urllib.parse import quote_plus

import httpx
from bs4 import BeautifulSoup
from pypdf import PdfReader

from ..config import MEDIA_DIR


async def web_search(query: str, max_results: int = 5) -> str:
    """Lightweight DuckDuckGo HTML search without extra containers or API keys."""
    url = f"https://html.duckduckgo.com/html/?q={quote_plus(query)}"
    headers = {"User-Agent": "Mozilla/5.0 (compatible; Loom/1.0)"}
    try:
        async with httpx.AsyncClient(timeout=12.0, follow_redirects=True) as client:
            resp = await client.get(url, headers=headers)
            resp.raise_for_status()
        soup = BeautifulSoup(resp.text, "html.parser")
        results = []
        for item in soup.select(".result")[:max_results]:
            title_el = item.select_one(".result__a")
            snippet_el = item.select_one(".result__snippet")
            if title_el:
                href = title_el.get("href", "")
                title = title_el.get_text(" ", strip=True)
                snippet = snippet_el.get_text(" ", strip=True) if snippet_el else ""
                results.append(f"- **{title}** ({href})\n  {snippet}")
        return "\n".join(results) if results else "No search results found."
    except Exception as exc:
        return f"Search error: {exc}"


async def fetch_url(url: str) -> str:
    """Fetch a static webpage and extract clean readable text."""
    headers = {"User-Agent": "Mozilla/5.0 (compatible; Loom/1.0)"}
    try:
        async with httpx.AsyncClient(timeout=15.0, follow_redirects=True) as client:
            resp = await client.get(url, headers=headers)
            resp.raise_for_status()
        soup = BeautifulSoup(resp.text, "html.parser")
        for tag in soup(["script", "style", "noscript", "svg"]):
            tag.decompose()
        text = "\n".join(line.strip() for line in soup.get_text("\n").splitlines() if line.strip())
        return text[:20000]
    except Exception as exc:
        return f"Fetch error: {exc}"


async def browse_page(url: str, screenshot_name: str = "") -> str:
    """Render a JS-heavy page with Playwright headless Chromium and extract text + optional screenshot."""
    try:
        from playwright.async_api import async_playwright
    except ImportError:
        return "Playwright is not installed in this environment."

    try:
        async with async_playwright() as p:
            browser = await p.chromium.launch(headless=True)
            page = await browser.new_page(viewport={"width": 1280, "height": 800})
            await page.goto(url, wait_until="networkidle", timeout=25000)
            title = await page.title()
            body_text = await page.inner_text("body")
            shot_note = ""
            if screenshot_name:
                safe_name = Path(screenshot_name).name
                shot_path = MEDIA_DIR / safe_name
                await page.screenshot(path=str(shot_path), full_page=False)
                shot_note = f"\nScreenshot saved: /api/media/{safe_name}"
            await browser.close()
        return f"Title: {title}{shot_note}\n\n{body_text[:18000]}"
    except Exception as exc:
        return f"Browser error: {exc}"


def read_document(workspace_path: str, file_path: str) -> str:
    """Read PDF, CSV, JSON, Markdown, or plain text documents."""
    p = Path(file_path)
    if not p.is_absolute():
        p = Path(workspace_path) / file_path
    if not p.exists():
        return f"Error: Document '{file_path}' not found."
    if p.suffix.lower() == ".pdf":
        reader = PdfReader(str(p))
        pages = [page.extract_text() or "" for page in reader.pages[:25]]
        return "\n\n".join(pages).strip()[:20000] or "(Empty PDF)"
    return p.read_text(encoding="utf-8", errors="replace")[:20000]
