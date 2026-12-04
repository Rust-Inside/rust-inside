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
from urllib.parse import urlencode

binary = Path(sys.argv[1]).resolve()
env = os.environ.copy()
for key in ("SAMPLE_API_TOKEN", "REPORT_DEMO_PASSWORD", "DATABASE_URL", "REPORT_DATABASE",
            "REPORT_IMAGE_EXTENSIONS", "REPORT_VIDEO_EXTENSIONS"):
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


def send(request):
    try:
        with urlopen(request, timeout=5) as response:
            return response.status, json.load(response)
    except HTTPError as error:
        return error.code, None


def report(origin, token, target):
    body = json.dumps({"target_id": target, "reason": "SPAM"}).encode()
    request = Request(origin + "/rpc/report", data=body,
                      headers={"Content-Type": "application/json", "Authorization": "Bearer " + token})
    return send(request)


def policy(origin, token):
    return send(Request(origin + "/v1/upload-policy", headers={"Authorization": "Bearer " + token}))


def upload(origin, token, report_id, name, data):
    url = origin + "/v1/reports/" + report_id + "/attachments?" + urlencode({"filename": name})
    return send(Request(url, data=data, headers={"Authorization": "Bearer " + token,
                                                "Content-Type": "application/octet-stream"}))


fixtures = Path(__file__).with_name("fixtures")


with tempfile.TemporaryDirectory() as directory:
    folder = Path(directory)
    config = folder / ".env"
    token = secrets.token_hex(24)
    for content, expected in [
        ("DATABASE_URL=sqlite://./first.sqlite\nSAMPLE_API_TOKEN=\n", "SAMPLE_API_TOKEN"),
        (f"DATABASE_URL=postgres://invalid\nSAMPLE_API_TOKEN={token}\n", "DATABASE_URL"),
        (f"REPORT_VIDEO_EXTENSIONS=jpg\nSAMPLE_API_TOKEN={token}", "REPORT_VIDEO_EXTENSIONS"),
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

        report_id = receipt["report_id"]
        assert policy(origin, "wrong")[0] == 401
        status, rules = policy(origin, token)
        assert status == 200 and rules["image_extensions"] == ["jpg", "jpeg", "png"]
        assert rules["video_extensions"] == ["mp4"]
        for name in ["frame.jpg", "frame.png", "frame.mp4"]:
            data = (fixtures / name).read_bytes()
            status, attachment = upload(origin, token, report_id, name.upper(), data)
            assert status == 201, (name, status)
            with sqlite3.connect(folder / "first.sqlite") as db:
                saved = db.execute("SELECT report_id,content FROM report_attachments WHERE id=?",
                                   (attachment["attachment_id"],)).fetchone()
                assert saved == (report_id, data)
        png = (fixtures / "frame.png").read_bytes()
        assert upload(origin, "wrong", report_id, "photo.png", png)[0] == 401
        assert upload(origin, token, "missing-receipt", "photo.png", png)[0] == 404
        for name, data in [("photo.jpg", png), ("video.mp4", png), ("file.png", b"text"),
                           ("bad.mp4", b"not a movie"), ("audio.mp4", (fixtures / "audio-only.mp4").read_bytes()), ("video.mp4", (fixtures / "frame.mov").read_bytes()),
                           ("video.mov", (fixtures / "frame.mov").read_bytes()),
                           ("image.webp", (fixtures / "frame.webp").read_bytes())]:
            assert upload(origin, token, report_id, name, data)[0] == 415, name
        assert upload(origin, token, report_id, "../photo.png", png)[0] == 400
        assert upload(origin, token, report_id, "large.mp4", bytes(rules["max_bytes"] + 1))[0] == 413

        with sqlite3.connect(folder / "first.sqlite") as db:
            db.execute("INSERT INTO reports VALUES ('other-receipt','sam','post-own','SPAM')")
        assert upload(origin, token, "other-receipt", "photo.png", png)[0] == 404

    with config.open("a") as file:
        file.write("REPORT_IMAGE_EXTENSIONS=.WEBP,webp\nREPORT_VIDEO_EXTENSIONS=mov\n")
    new_token = secrets.token_hex(24)
    with running(folder, SAMPLE_API_TOKEN=new_token) as origin:
        assert report(origin, token, "post-42")[0] == 401
        assert report(origin, new_token, "post-own")[0] == 403
        assert policy(origin, new_token)[1]["image_extensions"] == ["webp"]
        assert upload(origin, new_token, report_id, "previous.png", png)[0] == 415
        for ext in ["webp", "mov"]:
            assert upload(origin, new_token, report_id, "new." + ext, (fixtures / ("frame." + ext)).read_bytes())[0] == 201
    with running(folder, REPORT_IMAGE_EXTENSIONS="", REPORT_VIDEO_EXTENSIONS="") as origin:
        assert policy(origin, token)[1] == {"image_extensions": [], "video_extensions": [], "max_bytes": rules["max_bytes"]}
        assert upload(origin, token, report_id, "none.png", png)[0] == 415
    with sqlite3.connect(folder / "first.sqlite") as db:
        assert db.execute("SELECT COUNT(*) FROM report_attachments").fetchone() == (5,)
        assert db.execute("SELECT report_id, target_id FROM reports WHERE reporter_id='martin'").fetchall() == [(receipt["report_id"], "post-42")]
    assert not (folder / "reports.sqlite").exists()
    print("Verified .env-only startup, auth, report storage and configured photo/video uploads after restart")
