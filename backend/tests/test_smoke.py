"""Smoke tests for Loom FastAPI routes using an isolated temporary data dir."""

import os
import sys
import tempfile
import unittest
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

_TMP_DIR = tempfile.TemporaryDirectory()
os.environ["LOOM_DATA_DIR"] = _TMP_DIR.name

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


class LoomSmokeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._ctx = TestClient(app)
        cls.client = cls._ctx.__enter__()

    @classmethod
    def tearDownClass(cls) -> None:
        cls._ctx.__exit__(None, None, None)
        _TMP_DIR.cleanup()

    def test_auth_task_git_and_analytics_flow(self) -> None:
        r = self.client.get("/api/auth/status")
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.json()["needs_setup"])

        r = self.client.post("/api/auth/setup", json={"username": "admin", "password": "password123"})
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.json()["ok"])

        r = self.client.post("/api/tasks", json={"title": "Smoke Task"})
        self.assertEqual(r.status_code, 200)
        task_id = r.json()["id"]

        r = self.client.patch(f"/api/tasks/{task_id}", json={"title": "Renamed Smoke Task"})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["title"], "Renamed Smoke Task")

        r = self.client.get(f"/api/tasks/{task_id}/files")
        self.assertEqual(r.status_code, 200)
        self.assertIsInstance(r.json(), list)

        r = self.client.get(f"/api/tasks/{task_id}/git")
        self.assertEqual(r.status_code, 200)
        self.assertIn("is_repo", r.json())

        r = self.client.get("/api/search?q=Smoke")
        self.assertEqual(r.status_code, 200)

        r = self.client.get("/api/analytics")
        self.assertEqual(r.status_code, 200)
        self.assertIn("totals", r.json())

        r = self.client.get("/api/catalog/recommendations")
        self.assertEqual(r.status_code, 200)
        self.assertIn("recommendations", r.json())

        r = self.client.get("/api/mcp/servers")
        self.assertEqual(r.status_code, 200)
        self.assertIsInstance(r.json(), list)

        r = self.client.get("/api/snippets")
        self.assertEqual(r.status_code, 200)
        self.assertIsInstance(r.json(), list)

        r = self.client.get("/api/automations")
        self.assertEqual(r.status_code, 200)
        self.assertIsInstance(r.json(), list)

        r = self.client.get("/api/backup/export")
        self.assertEqual(r.status_code, 200)
        self.assertIn("snippets", r.json())

        r = self.client.get("/api/agents")
        self.assertEqual(r.status_code, 200)
        self.assertTrue(any(a.get("id") == "general" for a in r.json()))

        r = self.client.post("/api/projects", json={"name": "smoke-proj", "repo_url": ""})
        self.assertEqual(r.status_code, 200)
        proj_id = r.json()["id"]

        r = self.client.patch(f"/api/projects/{proj_id}", json={"shared_memory": "Use FastAPI and SQLite."})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json().get("shared_memory"), "Use FastAPI and SQLite.")

        r = self.client.patch(f"/api/tasks/{task_id}", json={"project_id": proj_id})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json().get("project_id"), proj_id)

        r = self.client.patch(f"/api/tasks/{task_id}", json={"project_id": None})
        self.assertEqual(r.status_code, 200)
        self.assertIsNone(r.json().get("project_id"))

        r = self.client.delete(f"/api/projects/{proj_id}")
        self.assertEqual(r.status_code, 200)

        r = self.client.delete(f"/api/tasks/{task_id}")
        self.assertEqual(r.status_code, 200)


if __name__ == "__main__":
    unittest.main()
