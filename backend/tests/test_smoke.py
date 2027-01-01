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
        cls._ctx = TestClient(app, headers={"X-Requested-With": "Loom"})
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

            # Inline vault image media route & SPA fallback gating
            (vault / "homepage").mkdir()
            (vault / "homepage" / "sketch.png").write_bytes(b"\x89PNG\r\n\x1a\n")
            self.assertEqual(self.client.get("/api/obsidian/media/homepage/sketch.png").status_code, 200)
            self.assertEqual(self.client.get("/api/obsidian/media/hello.md").status_code, 400)

            # Unmatched /api/* paths must return 404 JSON, never SPA index.html 200
            r_miss = self.client.get("/api/nonsense/zzz")
            self.assertEqual(r_miss.status_code, 404)
            self.assertIn("application/json", r_miss.headers.get("content-type", ""))
            r_norm = self.client.get("/api/obsidian/media/../secret.png")
            self.assertEqual(r_norm.status_code, 404)

            # Directly verify _resolve_vault_file rejects '..' traversal with 403
            from fastapi import HTTPException
            from app.routes import knowledge_routes

            with self.assertRaises(HTTPException) as ctx:
                knowledge_routes._resolve_vault_file(vault.resolve(), "../secret.png")
            self.assertEqual(ctx.exception.status_code, 403)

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

    def test_artifact_and_file_viewer_policy(self):
        import os
        import tempfile
        from pathlib import Path

        with tempfile.TemporaryDirectory() as root_dir, tempfile.TemporaryDirectory() as outside_dir:
            root = Path(root_dir)
            outside = Path(outside_dir)

            # Configure allowlist to temp root only
            self.client.put(
                "/api/settings",
                json={"obsidian_vault_path": str(root), "artifact_extra_roots": []},
            )

            # A9: Capabilities endpoint
            cap = self.client.get("/api/capabilities")
            self.assertEqual(cap.status_code, 200)
            cj = cap.json()
            self.assertTrue(cj["inline_images"])
            self.assertTrue(cj["html_sandbox"])
            self.assertTrue(cj["read_only"])
            self.assertIn(str(root.resolve()), cj["allowed_roots"])

            # A1: Valid PNG inline image
            png = root / "sketch.png"
            png.write_bytes(b"\x89PNG\r\n\x1a\n" + b"\x00" * 16)
            r = self.client.get("/api/fs/raw", params={"path": str(png), "inline_image": 1})
            self.assertEqual(r.status_code, 200)
            self.assertEqual(r.headers.get("content-type"), "image/png")
            self.assertEqual(r.headers.get("x-content-type-options"), "nosniff")

            # Non-image rejected with 415 when inline_image=1
            md = root / "report.md"
            md.write_text("# Report\nAll good.", encoding="utf-8")
            self.assertEqual(
                self.client.get("/api/fs/raw", params={"path": str(md), "inline_image": 1}).status_code,
                415,
            )

            # A2: Allowed markdown opens via /api/fs/meta
            meta = self.client.get("/api/fs/meta", params={"path": str(md)})
            self.assertEqual(meta.status_code, 200)
            self.assertEqual(meta.json()["viewer_kind"], "markdown")

            # Binary/unknown file sniffs as download attachment (C5)
            blob = root / "data.bin"
            blob.write_bytes(b"\x00\x01\x02\x03\xff")
            rb = self.client.get("/api/fs/raw", params={"path": str(blob)})
            self.assertEqual(rb.status_code, 200)
            self.assertIn("attachment", rb.headers.get("content-disposition", ""))

            # A3: Outside every root refused clearly
            secret_out = outside / "note.txt"
            secret_out.write_text("outside", encoding="utf-8")
            self.assertEqual(self.client.get("/api/fs/meta", params={"path": str(secret_out)}).status_code, 403)

            # A4: Symlink escape refused (when OS allows symlink creation)
            try:
                link = root / "escape.txt"
                os.symlink(secret_out, link)
                self.assertEqual(self.client.get("/api/fs/meta", params={"path": str(link)}).status_code, 403)
            except OSError:
                pass

            # A5: .. traversal refused before resolution
            self.assertEqual(
                self.client.get("/api/fs/meta", params={"path": f"{root}/../outside.txt"}).status_code,
                403,
            )

            # A6: Credential-shaped paths refused with explicit message
            for bad_name in (".env", ".hindsight.env", "credentials.json", "id_ed25519", "server.pem", "api.key", "my_secret.txt"):
                bad = root / bad_name
                bad.write_text("nope", encoding="utf-8")
                resp = self.client.get("/api/fs/meta", params={"path": str(bad)})
                self.assertEqual(resp.status_code, 403, msg=bad_name)
                self.assertIn("credential", resp.json()["detail"].lower())

            # Directory listing via /api/fs/meta filters out secrets & escapes; /api/fs/raw stays file-only
            dmeta = self.client.get("/api/fs/meta", params={"path": str(root)})
            self.assertEqual(dmeta.status_code, 200)
            dj = dmeta.json()
            self.assertEqual(dj["viewer_kind"], "directory")
            names = [e["name"] for e in dj["entries"]]
            self.assertIn("report.md", names)
            self.assertNotIn(".env", names)
            self.assertNotIn("api.key", names)
            self.assertNotIn("escape.txt", names)
            self.assertEqual(self.client.get("/api/fs/raw", params={"path": str(root)}).status_code, 400)

            # A7 + R4 + R7: HTML artifact handoff, sandbox CSP header, and newest-first list
            task_id = self.client.post("/api/tasks", json={"title": "Artifact Test"}).json()["id"]
            a1 = self.client.post(
                "/api/artifacts",
                json={"task_id": task_id, "title": "Older Note", "content": "hello"},
            )
            self.assertEqual(a1.status_code, 200)
            a2 = self.client.post(
                "/api/artifacts",
                json={
                    "session_id": f"loom-{task_id}",
                    "title": "Dashboard.html",
                    "content": "<!doctype html><html><body><h1>Hi</h1><script>1+1</script></body></html>",
                },
            )
            self.assertEqual(a2.status_code, 200)
            art_id = a2.json()["id"]
            raw_html = self.client.get(f"/api/artifacts/{art_id}/raw")
            self.assertEqual(raw_html.status_code, 200)
            self.assertEqual(raw_html.headers.get("content-security-policy"), "sandbox allow-scripts")
            self.assertNotIn("allow-same-origin", raw_html.headers.get("content-security-policy", ""))

            items = self.client.get(f"/api/tasks/{task_id}/artifacts").json()
            self.assertEqual(len(items), 2)
            self.assertEqual(items[0]["title"], "Dashboard.html")

    def test_csrf_and_preview_restrictions(self):
        # Cookie-authenticated mutating call without X-Requested-With or same-origin Origin must fail 403
        raw_client = TestClient(app)
        raw_client.cookies.update(self.client.cookies)
        r = raw_client.post("/api/tasks", json={"title": "CSRF test"})
        self.assertEqual(r.status_code, 403)
        self.assertIn("csrf", r.json()["detail"].lower())

        # Public / link-local metadata URLs rejected by /preview registration
        task_id = self.client.post("/api/tasks", json={"title": "Preview Security"}).json()["id"]
        self.assertEqual(
            self.client.put(f"/api/tasks/{task_id}/preview", json={"url": "http://169.254.169.254/latest/meta-data"}).status_code,
            400,
        )
        self.assertEqual(
            self.client.put(f"/api/tasks/{task_id}/preview", json={"url": "http://example.com"}).status_code,
            400,
        )
        self.assertEqual(
            self.client.put(f"/api/tasks/{task_id}/preview", json={"url": "http://127.0.0.1:5173"}).status_code,
            200,
        )

    def test_hermes_approval_routes_and_errors(self):
        from app.providers import hermes as hermes_mod

        # Unauthenticated approval call must return 401
        unauth = TestClient(app)
        self.assertEqual(
            unauth.post(
                "/api/tasks/nonexistent/approval",
                json={"run_id": "r1", "request_id": "req1", "execution_generation": 1, "choice": "once"},
            ).status_code,
            401,
        )

        task_id = self.client.post("/api/tasks", json={"title": "Approval Test"}).json()["id"]
        hermes_mod.clear_capabilities_cache()

        caps_ok = {
            "supported": True,
            "runs_sse": True,
            "run_events_template": "/v1/runs/{run_id}/events",
            "run_approval_template": "/v1/runs/{run_id}/approval",
            "tool_progress_events": True,
        }
        seen_payloads = []

        class _FakeResp:
            def __init__(self, status_code, body):
                self.status_code = status_code
                self._body = body
            def json(self):
                return self._body

        class _FakeClient:
            next_resp = _FakeResp(200, {"run_id": "run-1", "request_id": "req-1", "choice": "once", "resolved": True})
            def __init__(self, *a, **kw): pass
            async def __aenter__(self): return self
            async def __aexit__(self, *a): return False
            async def post(self, url, headers=None, json=None):
                seen_payloads.append((url, json))
                return self.next_resp

        with (
            patch("app.providers.hermes.fetch_capabilities", new=AsyncMock(return_value=caps_ok)),
            patch("app.providers.hermes.httpx.AsyncClient", _FakeClient),
        ):
            r = self.client.post(
                f"/api/tasks/{task_id}/approval",
                json={"run_id": "run-1", "request_id": "req-1", "execution_generation": 7, "choice": "once"},
            )
            self.assertEqual(r.status_code, 200)
            self.assertTrue(r.json()["resolved"])
            self.assertEqual(
                seen_payloads[-1][1],
                {"request_id": "req-1", "execution_generation": 7, "choice": "once"},
            )

            # 409 maps to friendly expired message
            _FakeClient.next_resp = _FakeResp(409, {"error": "approval_not_pending"})
            r409 = self.client.post(
                f"/api/tasks/{task_id}/approval",
                json={"run_id": "run-1", "request_id": "stale", "execution_generation": 1, "choice": "once"},
            )
            self.assertEqual(r409.status_code, 409)
            self.assertIn("expired", r409.json()["detail"].lower())

            # 400 maps to 400
            _FakeClient.next_resp = _FakeResp(400, {"error": {"message": "invalid_approval_choice"}})
            r400 = self.client.post(
                f"/api/tasks/{task_id}/approval",
                json={"run_id": "run-1", "request_id": "req-1", "execution_generation": 7, "choice": "bogus"},
            )
            self.assertEqual(r400.status_code, 400)

        # Verify dict-shaped /v1/capabilities endpoints parse cleanly
        import asyncio
        hermes_mod.clear_capabilities_cache()
        caps_body = {
            "features": {
                "approval_events": True,
                "run_approval_response": True,
                "run_events_sse": True,
                "tool_progress_events": True,
            },
            "endpoints": {
                "run_events": {"method": "GET", "path": "/v1/runs/{run_id}/events"},
                "run_approval": {"method": "POST", "path": "/v1/runs/{run_id}/approval"},
            },
        }

        class _FakeGetClient:
            def __init__(self, *a, **kw): pass
            async def __aenter__(self): return self
            async def __aexit__(self, *a): return False
            async def get(self, url, headers=None):
                return _FakeResp(200, caps_body)

        with patch("app.providers.hermes.httpx.AsyncClient", _FakeGetClient):
            parsed = asyncio.run(hermes_mod.fetch_capabilities(force=True))
        self.assertTrue(parsed["supported"])
        self.assertTrue(parsed["runs_sse"])
        self.assertEqual(parsed["run_events_template"], "/v1/runs/{run_id}/events")
        self.assertEqual(parsed["run_approval_template"], "/v1/runs/{run_id}/approval")

        # Verify live Lane B approval.request payload with prompt_id & deadline_at
        live_ev = {
            "event": "approval.request",
            "kind": "approval",
            "run_id": "run_fe40416c218749a09e9fb1e13083ae72",
            "prompt_id": "b784c488de57498d850253204a21565f",
            "execution_generation": 1,
            "command": "<write to SOUL.md>",
            "description": "Write to protected agent-instruction file(s): SOUL.md.",
            "choices": ["once", "deny"],
            "created_at": 1798678064.062778,
            "deadline_at": 1798678124.062778,
            "seq": 3,
        }
        extracted = hermes_mod._extract_approval_request(live_ev)
        self.assertIsNotNone(extracted)
        self.assertEqual(extracted["run_id"], "run_fe40416c218749a09e9fb1e13083ae72")
        self.assertEqual(extracted["request_id"], "b784c488de57498d850253204a21565f")
        self.assertEqual(extracted["execution_generation"], 1)
        self.assertEqual(extracted["choices"], ["once", "deny"])
        self.assertAlmostEqual(extracted["deadline_at"], 1798678124.062778, places=3)


if __name__ == "__main__":
    unittest.main()
