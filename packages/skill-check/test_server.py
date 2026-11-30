"""Tests for the skill-check service. Run with `python -m unittest` in this folder.

SkillSpector itself is stood in for, so these run anywhere; the image workflow scans a
real skill with the real scanner.
"""

import json
import os
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer

import server

TOKEN = "test-token-0123456789"
REPORT = {"risk_assessment": {"score": 12, "severity": "LOW"}, "issues": []}


def fake_runner(seen):
    def run(folder, report):
        seen["files"] = sorted(
            os.path.relpath(os.path.join(root, name), folder)
            for root, _, names in os.walk(folder)
            for name in names
        )
        seen["folder"] = folder
        with open(report, "w", encoding="utf-8") as handle:
            json.dump(REPORT, handle)

    return run


class Paths(unittest.TestCase):
    def test_keeps_files_inside_the_skill(self):
        self.assertEqual(str(server.safe_path("references/style.md")), "references/style.md")
        for bad in ["/etc/passwd", "../x.md", "a/../../x", "a\\b", "", None, 3]:
            with self.assertRaises(server.BadRequest, msg=repr(bad)):
                server.safe_path(bad)

    def test_needs_a_skill_md_at_the_top(self):
        with self.assertRaises(server.BadRequest):
            server.files_of({"files": [{"path": "notes/SKILL.md", "content": "x"}]})
        with self.assertRaises(server.BadRequest):
            server.files_of({"files": []})
        self.assertEqual(
            len(server.files_of({"files": [{"path": "SKILL.md", "content": "x"}]})), 1
        )

    def test_token(self):
        self.assertTrue(server.allowed(f"Bearer {TOKEN}", TOKEN))
        self.assertFalse(server.allowed("Bearer wrong", TOKEN))
        self.assertFalse(server.allowed(None, TOKEN))
        self.assertFalse(server.allowed("Bearer ", ""))


class Endpoint(unittest.TestCase):
    def setUp(self):
        self.seen = {}
        server.Handler.token = TOKEN
        server.Handler.runner = staticmethod(fake_runner(self.seen))
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        self.base = f"http://127.0.0.1:{self.httpd.server_address[1]}"

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()

    def post(self, body, token=TOKEN):
        request = urllib.request.Request(
            f"{self.base}/scan",
            data=json.dumps(body).encode(),
            headers={"content-type": "application/json", "authorization": f"Bearer {token}"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(request) as response:
                return response.status, json.load(response)
        except urllib.error.HTTPError as error:
            return error.code, json.load(error)

    def test_scans_the_files_and_cleans_up(self):
        status, body = self.post(
            {
                "files": [
                    {"path": "SKILL.md", "content": "---\nname: hooks\n---\nThree hooks."},
                    {"path": "references/style.md", "content": "Short."},
                ]
            }
        )
        self.assertEqual(status, 200)
        self.assertEqual(body, REPORT)
        self.assertEqual(self.seen["files"], ["SKILL.md", os.path.join("references", "style.md")])
        self.assertFalse(os.path.exists(self.seen["folder"]))

    def test_refuses_without_the_token(self):
        status, _ = self.post({"files": [{"path": "SKILL.md", "content": "x"}]}, token="nope")
        self.assertEqual(status, 401)
        self.assertNotIn("files", self.seen)

    def test_refuses_a_path_outside_the_skill(self):
        status, body = self.post(
            {"files": [{"path": "SKILL.md", "content": "x"}, {"path": "../x", "content": "y"}]}
        )
        self.assertEqual(status, 400)
        self.assertIn("not a path inside", body["error"])

    def test_health(self):
        with urllib.request.urlopen(f"{self.base}/health") as response:
            self.assertEqual(json.load(response), {"ok": True})


if __name__ == "__main__":
    unittest.main()
