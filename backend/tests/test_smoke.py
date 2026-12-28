"""Smoke tests for Thin-Loom FastAPI routes using an isolated temporary data dir."""

import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

_TMP_DIR = tempfile.TemporaryDirectory()
os.environ["LOOM_DATA_DIR"] = _TMP_DIR.name

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


async def _mock_hermes_responses_stream(
    input_content,
    fallback_messages=None,
    model="",
    previous_response_id="",
    session_id="",
    timeout=180.0,
):
    yield {"type": "route", "model": model or "deepseek/deepseek-v4-pro"}
    yield {"type": "tool_start", "id": "call-1", "name": "mcp__hindsight__recall", "args": "homelab setup"}
    yield {"type": "tool_done", "id": "call-1", "name": "mcp__hindsight__recall", "args": "homelab setup", "duration_s": 0.1}
    yield {"type": "thinking", "content": "Checking context..."}
    yield {"type": "delta", "content": "Hello from "}
    yield {"type": "delta", "content": "Hermes!"}
    yield {
        "type": "done",
        "response_id": "resp-test-1",
        "generation_id": "resp-test-1",
        "model": model or "deepseek/deepseek-v4-pro",
        "content": "Hello from Hermes!",
        "thinking": "Checking context...",
        "tool_logs": [{"name": "mcp__hindsight__recall", "summary": "homelab setup", "duration_s": 0.1, "raw": ""}],
        "prompt_tokens": 100,
        "cached_tokens": 50,
        "completion_tokens": 10,
        "cached_pct": 50,
        "cost_usd": 0.0012,
    }


class ThinLoomSmokeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._ctx = TestClient(app)
        cls.client = cls._ctx.__enter__()

    @classmethod
    def tearDownClass(cls) -> None:
        cls._ctx.__exit__(None, None, None)
        _TMP_DIR.cleanup()

    def test_01_preview_requires_auth(self) -> None:
        r = self.client.get("/preview/some-task-id/")
        self.assertEqual(r.status_code, 401)
        r = self.client.get("/api/media/nonexistent.png")
        self.assertEqual(r.status_code, 401)

    def test_02_auth_settings_preview_stream_and_analytics_flow(self) -> None:
        r = self.client.get("/api/auth/status")
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.json()["needs_setup"])

        r = self.client.post("/api/auth/setup", json={"username": "admin", "password": "password123"})
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.json()["ok"])

        # Settings mask keys and do not overwrite when blank
        r = self.client.put(
            "/api/settings",
            json={
                "hermes_url": "http://127.0.0.1:8642/v1",
                "hermes_api_key": "hermes-secret-key-1234567890",
                "openrouter_api_key": "sk-or-v1-testkey-1234567890",
            },
        )
        self.assertEqual(r.status_code, 200)

        r = self.client.get("/api/settings")
        self.assertEqual(r.status_code, 200)
        s = r.json()
        self.assertEqual(s["hermes_url"], "http://127.0.0.1:8642/v1")
        self.assertIn("••••", s["hermes_api_key_masked"])
        self.assertIn("••••", s["openrouter_api_key_masked"])

        # Blank patch should preserve existing secret keys
        r = self.client.put("/api/settings", json={"hermes_api_key": "", "openrouter_api_key": ""})
        self.assertEqual(r.status_code, 200)
        s2 = self.client.get("/api/settings").json()
        self.assertIn("••••", s2["hermes_api_key_masked"])
        self.assertIn("••••", s2["openrouter_api_key_masked"])

        # Status endpoint returns hermes, credits, and m4_mini keys
        with (
            patch("app.providers.openrouter.fetch_credits", new=AsyncMock(return_value={"configured": True, "remaining_usd": 12.34, "total_usage": 1.0})),
            patch("app.providers.openrouter.fetch_key_usage", new=AsyncMock(return_value={"configured": True, "usage": 1.0, "usage_daily": 0.05})),
            patch("app.providers.hermes.check_health", new=AsyncMock(return_value={"online": True, "latency_ms": 12, "models": ["deepseek/deepseek-v4-pro"], "default_model": "deepseek/deepseek-v4-pro"})),
            patch("app.providers.local_m4.check_health", new=AsyncMock(return_value={"online": True, "latency_ms": 8, "model": "Qwen3.5-9B-8bit"})),
        ):
            r = self.client.get("/api/status")
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertIn("hermes", body)
        self.assertIn("credits", body)
        self.assertIn("m4_mini", body)
        self.assertTrue(body["hermes"]["online"])

        # Task CRUD + /preview registration + unconfigured 404
        r = self.client.post("/api/tasks", json={"title": "Smoke Task"})
        self.assertEqual(r.status_code, 200)
        task_id = r.json()["id"]

        r = self.client.get(f"/preview/{task_id}/")
        self.assertEqual(r.status_code, 404)

        r = self.client.put(f"/api/tasks/{task_id}/preview", json={"port": 5173})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["preview_url"], "http://127.0.0.1:5173")

        r = self.client.put(f"/api/tasks/{task_id}/preview", json={"url": "http://127.0.0.1:3000"})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["preview_url"], "http://127.0.0.1:3000")

        r = self.client.delete(f"/api/tasks/{task_id}/preview")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["preview_url"], "")

        # Mocked Hermes /v1/responses SSE stream
        with (
            patch("app.providers.hermes.responses_stream", side_effect=_mock_hermes_responses_stream),
            patch("app.providers.openrouter.fetch_credits", new=AsyncMock(return_value={"configured": True, "remaining_usd": 12.34, "total_usage": 1.0})),
            patch("app.providers.openrouter.fetch_key_usage", new=AsyncMock(return_value={"configured": True, "usage": 1.0, "usage_daily": 0.05})),
        ):
            r = self.client.post(
                f"/api/tasks/{task_id}/stream",
                json={"prompt": "Say hello", "model": "deepseek/deepseek-v4-pro"},
            )
        self.assertEqual(r.status_code, 200)
        self.assertIn("Hello from ", r.text)
        self.assertIn('"type": "tool_start"', r.text)
        self.assertIn('"type": "done"', r.text)

        # Verify persisted messages, response_id, and spend ledger
        detail = self.client.get(f"/api/tasks/{task_id}").json()
        self.assertEqual(len(detail["messages"]), 2)
        self.assertEqual(detail["messages"][1]["content"], "Hello from Hermes!")
        self.assertEqual(detail["task"]["hermes_response_id"], "resp-test-1")
        self.assertAlmostEqual(detail["task"]["total_cost_usd"], 0.0012, places=6)

        analytics = self.client.get("/api/analytics").json()
        self.assertEqual(analytics["totals"]["total_calls"], 1)
        self.assertAlmostEqual(analytics["totals"]["total_spend_usd"], 0.0012, places=4)

        # Remaining core endpoints
        self.assertEqual(self.client.get("/api/snippets").status_code, 200)
        self.assertEqual(self.client.get("/api/backup/export").status_code, 200)
        self.assertEqual(self.client.get(f"/api/tasks/{task_id}/files").status_code, 200)
        self.assertEqual(self.client.get(f"/api/tasks/{task_id}/git").status_code, 200)
        self.assertEqual(self.client.get("/api/search?q=Hello").status_code, 200)

        r = self.client.post("/api/projects", json={"name": "smoke-proj", "repo_url": ""})
        self.assertEqual(r.status_code, 200)
        proj_id = r.json()["id"]
        self.assertEqual(self.client.delete(f"/api/projects/{proj_id}").status_code, 200)
        self.assertEqual(self.client.delete(f"/api/tasks/{task_id}").status_code, 200)

    def test_obsidian_and_hindsight_routes(self):
        import tempfile
        from pathlib import Path

        with tempfile.TemporaryDirectory() as tmp_vault:
            vault = Path(tmp_vault)
            (vault / ".obsidian").mkdir()
            (vault / ".obsidian" / "app.json").write_text("{}", encoding="utf-8")
            (vault / "hello.md").write_text("# Hello Vault\nTest note.", encoding="utf-8")
            (vault / "doc.pdf").write_bytes(b"%PDF-1.4")

            r = self.client.put("/api/settings", json={"obsidian_vault_path": str(vault)})
            self.assertEqual(r.status_code, 200)

            # List ignores hidden .obsidian directory and binary .pdf files
            r = self.client.get("/api/obsidian/files")
            self.assertEqual(r.status_code, 200)
            paths = [f["path"] for f in r.json()["files"]]
            self.assertIn("hello.md", paths)
            self.assertNotIn("doc.pdf", paths)
            self.assertFalse(any(p.startswith(".obsidian") for p in paths))

            # Read & write note
            r = self.client.get("/api/obsidian/file", params={"path": "hello.md"})
            self.assertEqual(r.status_code, 200)
            self.assertIn("Hello Vault", r.json()["content"])

            r = self.client.put("/api/obsidian/file", json={"path": "notes/new.md", "content": "# New\nSaved!"})
            self.assertEqual(r.status_code, 200)
            self.assertTrue((vault / "notes" / "new.md").exists())

            # Path traversal and hidden files rejected
            self.assertEqual(self.client.get("/api/obsidian/file", params={"path": "../secret.md"}).status_code, 403)
            self.assertEqual(self.client.get("/api/obsidian/file", params={"path": ".obsidian/app.json"}).status_code, 403)

            # Inline vault image media route
            (vault / "homepage").mkdir()
            (vault / "homepage" / "sketch.png").write_bytes(b"\x89PNG\r\n\x1a\n")
            self.assertEqual(self.client.get("/api/obsidian/media/homepage/sketch.png").status_code, 200)
            self.assertEqual(self.client.get("/api/obsidian/media/hello.md").status_code, 400)
            self.assertEqual(self.client.get("/api/obsidian/media/../secret.png").status_code, 403)

            # Hindsight banks proxy (mocked)
            class _FakeResp:
                status_code = 200
                def raise_for_status(self): pass
                def json(self): return {"banks": [{"bank_id": "personal", "name": "personal"}]}

            class _FakeClient:
                def __init__(self, *a, **kw): pass
                async def __aenter__(self): return self
                async def __aexit__(self, *a): return False
                async def get(self, url, **kw): return _FakeResp()

            with patch("app.routes.knowledge_routes.httpx.AsyncClient", _FakeClient):
                r = self.client.get("/api/hindsight/banks")
            self.assertEqual(r.status_code, 200)
            self.assertEqual(r.json()["banks"][0]["id"], "personal")


if __name__ == "__main__":
    unittest.main()
