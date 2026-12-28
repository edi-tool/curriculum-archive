"""版を固定したLODだけを取得する。manifest/lod-sources.json に無いURLへは接続しない。"""
import hashlib
import json
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlparse

from . import CACHE, MANIFEST

ALLOWED_HOSTS = {"raw.githubusercontent.com"}
USER_AGENT = "curriculum-archive-build/0.1"


class FetchError(RuntimeError):
    pass


def sources() -> list[dict]:
    return json.loads((MANIFEST / "lod-sources.json").read_text("utf-8"))


def verify(src: dict, body: bytes) -> None:
    digest = hashlib.sha256(body).hexdigest()
    if digest != src["sha256"]:
        raise FetchError(f"SHA-256が一致しません: {src['id']} ({digest})")


def check_url(url: str) -> None:
    u = urlparse(url)
    if u.scheme != "https" or u.hostname not in ALLOWED_HOSTS:
        raise FetchError(f"許可されていない取得先です: {url}")


def _download(src: dict) -> bytes:
    check_url(src["url"])
    req = urllib.request.Request(src["url"], headers={"User-Agent": USER_AGENT})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                check_url(r.url)
                return r.read(src["bytes"] + 1)
        except urllib.error.HTTPError as e:
            if e.code < 500:  # 403・404・429は相手の意思表示なので再試行しない
                raise FetchError(f"{src['id']}: HTTP {e.code}") from e
        except (urllib.error.URLError, TimeoutError):
            pass
        time.sleep(2 ** (attempt + 1))
    raise FetchError(f"取得できませんでした: {src['id']}")


def fetch_one(src: dict) -> Path:
    path = CACHE / "lod" / src["file"]
    if path.exists():
        body = path.read_bytes()
        if hashlib.sha256(body).hexdigest() == src["sha256"]:
            return path
    body = _download(src)
    verify(src, body)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(body)
    return path


def fetch_all() -> dict[str, Path]:
    srcs = sources()
    with ThreadPoolExecutor(4) as pool:
        return dict(zip([s["id"] for s in srcs], pool.map(fetch_one, srcs)))
