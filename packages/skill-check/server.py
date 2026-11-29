"""The skill-check service: NVIDIA SkillSpector behind one small HTTP endpoint.

Takewon's backend (convex/lib/skillLibrary.ts) posts a skill's text files here when it is
added from the library or changed, and on every publish:

    POST /scan   {"files": [{"path": "SKILL.md", "content": "..."}, ...]}
    ->           SkillSpector's JSON report (risk_assessment, issues)

    GET /health  -> {"ok": true}

The files are written to a fresh folder that is deleted afterwards, and SkillSpector runs
its static checks only (--no-llm), so nothing leaves the server and no key is needed.
Only text files are accepted: Takewon never sends a skill's scripts.

Settings:
    SKILL_CHECK_TOKEN  Required. Callers send it as "Authorization: Bearer <token>".
    PORT               Default 8080.
"""

from __future__ import annotations

import hmac
import json
import os
import shutil
import subprocess
import sys
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import PurePosixPath

MAX_BODY = 2 * 1024 * 1024
MAX_FILES = 50
SCAN_SECONDS = 50


class BadRequest(Exception):
    pass


def safe_path(raw: object) -> PurePosixPath:
    """A relative path inside the scan folder, or BadRequest."""
    if not isinstance(raw, str) or not raw or len(raw) > 200 or "\x00" in raw or "\\" in raw:
        raise BadRequest("Each file needs a short relative path.")
    path = PurePosixPath(raw)
    if path.is_absolute() or any(part in ("", ".", "..") for part in path.parts):
        raise BadRequest(f"{raw} is not a path inside the skill.")
    return path


def files_of(body: object) -> list[tuple[PurePosixPath, str]]:
    if not isinstance(body, dict) or not isinstance(body.get("files"), list):
        raise BadRequest('Send {"files": [{"path", "content"}]}.')
    files = body["files"]
    if not files or len(files) > MAX_FILES:
        raise BadRequest(f"Send between 1 and {MAX_FILES} files.")
    out: list[tuple[PurePosixPath, str]] = []
    for item in files:
        if not isinstance(item, dict) or not isinstance(item.get("content"), str):
            raise BadRequest("Each file needs its content as text.")
        out.append((safe_path(item.get("path")), item["content"]))
    if not any(path.name.lower() == "skill.md" and len(path.parts) == 1 for path, _ in out):
        raise BadRequest("A skill needs a SKILL.md at its top.")
    return out


def run_skillspector(folder: str, report: str) -> None:
    """Runs the scanner. A finding is not a failure; only a missing report is."""
    subprocess.run(
        ["skillspector", "scan", folder, "--no-llm", "--format", "json", "--output", report],
        check=False,
        capture_output=True,
        timeout=SCAN_SECONDS,
    )


def scan(files: list[tuple[PurePosixPath, str]], runner=run_skillspector) -> dict:
    work = tempfile.mkdtemp(prefix="skill-check-")
    try:
        skill = os.path.join(work, "skill")
        for path, content in files:
            target = os.path.join(skill, *path.parts)
            os.makedirs(os.path.dirname(target), exist_ok=True)
            with open(target, "w", encoding="utf-8") as handle:
                handle.write(content)
        report = os.path.join(work, "report.json")
        runner(skill, report)
        with open(report, encoding="utf-8") as handle:
            return json.load(handle)
    finally:
        shutil.rmtree(work, ignore_errors=True)


def allowed(header: str | None, token: str) -> bool:
    if not token or not header or not header.startswith("Bearer "):
        return False
    return hmac.compare_digest(header[len("Bearer ") :].encode(), token.encode())


class Handler(BaseHTTPRequestHandler):
    token = ""
    runner = staticmethod(run_skillspector)

    def answer(self, status: int, body: dict) -> None:
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:  # noqa: N802 (the standard library's name)
        if self.path == "/health":
            self.answer(200, {"ok": True})
        else:
            self.answer(404, {"error": "Not found."})

    def do_POST(self) -> None:  # noqa: N802
        if self.path != "/scan":
            self.answer(404, {"error": "Not found."})
            return
        if not allowed(self.headers.get("authorization"), self.token):
            self.answer(401, {"error": "Send the skill-check token."})
            return
        length = int(self.headers.get("content-length") or 0)
        if length <= 0 or length > MAX_BODY:
            self.answer(413, {"error": "The skill is too large to check."})
            return
        try:
            report = scan(files_of(json.loads(self.rfile.read(length))), self.runner)
        except (BadRequest, json.JSONDecodeError) as problem:
            self.answer(400, {"error": str(problem)})
            return
        except (OSError, ValueError, subprocess.TimeoutExpired):
            self.answer(502, {"error": "SkillSpector could not check this skill."})
            return
        self.answer(200, report)

    def log_message(self, format: str, *args: object) -> None:  # noqa: A002
        # One line per request, never the skill's text.
        sys.stderr.write(f"{self.command} {self.path} {args[1] if len(args) > 1 else ''}\n")


def main() -> None:
    token = os.environ.get("SKILL_CHECK_TOKEN", "").strip()
    if len(token) < 16:
        sys.exit("Set SKILL_CHECK_TOKEN to a random value of at least 16 characters.")
    Handler.token = token
    port = int(os.environ.get("PORT", "8080"))
    print(f"skill-check listening on :{port}", flush=True)
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()


if __name__ == "__main__":
    main()
