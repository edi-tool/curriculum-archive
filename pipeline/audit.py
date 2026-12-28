"""公開物の監査。承認記録のない本文や、想定外のファイルが1つでもあれば失敗させる。"""
import json
import re
from pathlib import Path

from .rights import Gate

TEXT_DIRS = ("text", "search", "compare", "textbooks", "commentary")
FORBIDDEN_SUFFIXES = {".pdf", ".jpg", ".jpeg", ".png", ".tif", ".tiff", ".jp2", ".zip", ".gz", ".ttl", ".sqlite", ".db"}
SENTINEL = "RESTRICTED-SENTINEL-DO-NOT-PUBLISH"
_SECRET = re.compile(r"ghp_[A-Za-z0-9]{20,}|github_pat_\w{20,}|sk-[A-Za-z0-9_-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY")
METADATA_KEYS = {"text", "body", "content", "excerpt", "ocr"}


def audit(root: Path, gate: Gate) -> list[str]:
    problems: list[str] = []
    approved = gate.approved_ids()
    data = root / "data" if (root / "data").is_dir() else root
    if not (data / "catalog.json").exists():
        return [f"監査対象がありません: {data}"]
    for p in sorted(root.rglob("*")):
        if not p.is_file():
            continue
        rel = p.relative_to(root).as_posix()
        if p.suffix.lower() in FORBIDDEN_SUFFIXES:
            problems.append(f"公開を想定していない形式: {rel}")
            continue
        body = p.read_text("utf-8")
        if SENTINEL in body:
            problems.append(f"非公開の目印が混入: {rel}")
        if _SECRET.search(body):
            problems.append(f"認証情報らしき文字列: {rel}")
    for d in TEXT_DIRS:
        for p in (data / d).rglob("*.json"):
            if p.name == "index.json":
                continue
            ids = json.loads(p.read_text("utf-8")).get("rights")
            if not ids or not set(ids) <= approved:
                problems.append(f"承認記録のない本文データ: {p.relative_to(data).as_posix()}")
    for doc in json.loads((data / "catalog.json").read_text("utf-8")):
        if METADATA_KEYS & doc.keys():
            problems.append(f"目録に本文らしき項目: {doc['id']}")
        if not doc["url"].startswith("http"):
            problems.append(f"原典URLが不正: {doc['id']}")
    return problems
