"""Exercise config-only startup for both report sample binaries."""
import json
import os
import secrets
import sqlite3
import subprocess
import sys
import tempfile
from contextlib import contextmanager
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

binary = Path(sys.argv[1]).resolve()
env = os.environ.copy()
for key in ("SAMPLE_API_TOKEN", "REPORT_DEMO_PASSWORD", "DATABASE_URL", "REPORT_DATABASE"):
    env.pop(key, None)
env["RUST_INSIDE_BIND"] = "127.0.0.1:0"


@contextmanager
def running(directory, **overrides):
    process = subprocess.Popen([binary], cwd=directory, env=env | overrides,
                               stdout=subprocess.PIPE, text=True)
    try:
        line = process.stdout.readline().strip()
        assert line.startswith("Listening on "), line
        yield "http://" + line.split()[-1]
    finally:
        process.terminate()
        process.wait(timeout=10)


def report(origin, token, target):
    body = json.dumps({"target_id": target, "reason": "SPAM"}).encode()
    request = Request(origin + "/rpc/report", data=body,
                      headers={"Content-Type": "application/json", "Authorization": "Bearer " + token})
    try:
        with urlopen(request, timeout=5) as response:
            return response.status, json.load(response)
    except HTTPError as error:
        return error.code, None


with tempfile.TemporaryDirectory() as directory:
    folder = Path(directory)
    config = folder / ".env"
    token = secrets.token_hex(24)
    for content, expected in [
        ("DATABASE_URL=sqlite://./first.sqlite\nSAMPLE_API_TOKEN=\n", "SAMPLE_API_TOKEN"),
        (f"DATABASE_URL=postgres://invalid\nSAMPLE_API_TOKEN={token}\n", "DATABASE_URL"),
        (f"malformed line {token}\n", ".env"),
    ]:
        config.write_text(content)
        result = subprocess.run([binary], cwd=folder, env=env, capture_output=True, text=True, timeout=5)
        assert result.returncode and expected in result.stderr and token not in result.stderr
        assert "Listening on" not in result.stdout
    config.write_text(f"DATABASE_URL=sqlite://./first.sqlite\nSAMPLE_API_TOKEN={token}\n")
    with running(folder) as origin:
        assert report(origin, "invalid", "post-42")[0] == 401
        assert report(origin, token, "post-own")[0] == 403
        status, receipt = report(origin, token, "post-42")
        assert status == 200 and receipt["reporter_id"] == "martin"

    new_token = secrets.token_hex(24)
    with running(folder, SAMPLE_API_TOKEN=new_token) as origin:
        assert report(origin, token, "post-42")[0] == 401
        assert report(origin, new_token, "post-own")[0] == 403
    with sqlite3.connect(folder / "first.sqlite") as db:
        assert db.execute("SELECT report_id, target_id FROM reports").fetchall() == [(receipt["report_id"], "post-42")]
    assert not (folder / "reports.sqlite").exists()
    print("Verified .env-only startup, auth, report storage and persistence after restart")
