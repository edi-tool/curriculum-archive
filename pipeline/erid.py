"""ブラウザーで手動保存した国研の旧学習指導要領を変換する。通信は行わない。"""

import json
import re

from . import CACHE, catalog, historical
from .rights import Gate

_CHAPTER_FILE = re.compile(r"chap([1-4])(?:-(\d+))?\.htm")
_HEADING = re.compile(r"^第\s*\d+\s*([章節款])\s*(.+)$")
_ARCHIVE = "https://warp.ndl.go.jp/web/20251203100946/"
_SEPARATE_NOTICE = {
    "SRC-0325": "○文部省告示第273号",
    "SRC-0338": "○文部省告示第189号",
}
_SLUGS = historical.SLUGS | {
    "特別教育活動": "tokubetsu-kyoiku", "学校行事等": "gyoji",
    "各教科以外の教育活動": "kyoiku-katsudo", "英語": "eigo",
}


def compact(text: str) -> str:
    return re.sub(r"\s", "", text)


def chapter_blocks(path) -> list[tuple]:
    raw = path.read_text("utf-8-sig")
    if "\ufffd" in raw:
        raise ValueError(f"置換文字が含まれています: {path.name}")
    if path.suffix == ".txt":
        return [("p", 0, line.strip()) for line in raw.splitlines() if line.strip()]

    body = re.search(r"(?is)<body\b[^>]*>(.*?)(?:</body\s*>|</html\s*>)", raw)
    if not body:
        raise ValueError(f"本文領域を確認できません: {path.name}")
    # 画像・ページのナビゲーション類から表示文を取り込まない。
    contents = re.sub(r"(?is)<!--.*?-->|<(script|style)\b[^>]*>.*?</\1\s*>", "", body[1])
    contents = re.sub(r"(?is)<img\b[^>]*>", "", contents)
    parser = historical.Blocks()
    parser.feed(contents)
    parser.close()
    parser.flush()
    return [b for b in parser.out if b[0] != "t" or any(c["x"] for r in b[2] for c in r)]


def read_subjects(folder, original: str, kind: str, school: str) -> list[dict]:
    state_file = "state.json" if kind == "text" else "fetch-state.json"
    done = json.loads((folder / state_file).read_text("utf-8-sig"))["done"]
    base = original.rsplit("/", 1)[0] + "/"
    links = dict.fromkeys(u.split("#", 1)[0] for u in done[original]["links"] if u.startswith(base))
    subjects: dict[str, dict] = {}
    for url in links:
        page = url.removeprefix(base)
        if page in ("index.htm", "app.htm"):
            # 表紙・目次と、改訂の要点や学校教育法施行規則を収録した別冊付録を除く。
            continue
        part = _CHAPTER_FILE.fullmatch(page)
        if not part:
            raise ValueError(f"章の範囲を確認できません: {url}")
        file = done[url]["file"]
        if not re.fullmatch(r"(?:\d{2}-)?chap[1-4](?:-\d+)?\.(?:htm|txt)", file):
            raise ValueError(f"保存ファイル名が不正です: {file}")
        body = chapter_blocks(folder / file)

        # 第4章の後ろに併載された経過措置の別告示を除く。
        if page == "chap4.htm" and folder.name in _SEPARATE_NOTICE:
            notice = _SEPARATE_NOTICE[folder.name]
            end = next(i for i, (_, _, t) in enumerate(body) if isinstance(t, str) and compact(t) == notice)
            body = body[:end]
        first = body[0][2]
        head = _HEADING.fullmatch(first)
        if head is None:
            raise ValueError(f"章・節の見出しがありません: {file}")
        while body and isinstance(body[0][2], str) and compact(body[0][2]) == compact(first):
            body.pop(0)

        chapter, section = part.groups()
        if (chapter == "2" or chapter == "3") and section and head[1] == "章":
            if folder.name == "SRC-0310" and page == "chap3-1.htm" and body[0][2] == "学校行事等":
                body.pop(0)  # 改行された章題の続き
            first = body.pop(0)[2]
            head = _HEADING.fullmatch(first)
            if head is None or head[1] != "節":
                raise ValueError(f"教科等の見出しがありません: {file}")
        while body and isinstance(body[0][2], str) and compact(body[0][2]) == compact(first):
            body.pop(0)

        name = "総則" if chapter == "1" else compact(head[2])
        if school == "UpperSecondary" and name in ("体育", "音楽", "美術", "英語", "理数"):
            name += "(専門)"
        slug = _SLUGS.get(name, page.removesuffix(".htm"))
        blocks = [(k, level, value) if k != "p" else heading(value) for k, level, value in body]
        if slug in subjects and chapter != "1":
            raise ValueError(f"教科等の識別子が重複しています: {slug}")
        if slug in subjects:
            subjects[slug]["body"] += [("h", 1, first), *blocks]
        else:
            subjects[slug] = {"name": name, "head": first, "body": blocks}
    if not subjects:
        raise ValueError(f"告示本文がありません: {folder.name}")
    return [{"slug": slug, "name": s["name"], "sections": historical.sections(slug, [s["head"]], s["body"])}
            for slug, s in subjects.items()]


def heading(text: str) -> tuple:
    if len(text) <= 65 and not re.search(r"[。．]", text):
        section = _HEADING.fullmatch(text)
        if section:
            return "h", {"章": 1, "節": 1, "款": 2}[section[1]], text
        if re.fullmatch(r"第\s*\d+\s+[\w 　・()（）]+", text):
            return "h", 3, text
        if historical.grade(text):
            return "h", 4, text
    return "p", 0, text


def import_all() -> dict[str, tuple[int, int]]:
    editions = [e for e in historical.editions() if "erid" in e]
    Gate.load().require_text(*(e["asset"] for e in editions))
    records = {r["record_id"]: r for r in catalog.load_seed()}
    editions_data = []
    for e in editions:
        asset = e["asset"]
        original = records[asset]["source_url"]
        subjects = read_subjects(CACHE / "erid" / asset, original, e["erid"], e["new"]["course"])
        editions_data.append({"id": e["id"], "asset": asset, "source": _ARCHIVE + original,
                              "abridged": False, "subjects": subjects})
    return {d["id"]: historical.write_edition(d) for d in editions_data}
