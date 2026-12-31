"""ブラウザーで手動保存した国研の旧学習指導要領を変換する。通信は行わない。"""

import re
import unicodedata

from . import CACHE, catalog, historical
from .rights import Gate

_CHAPTER_FILE = re.compile(r"chap([1-5])(?:-(\d+))?\.htm")
_HEADING = re.compile(r"^第\s*\d+\s*([章節款])\s*(.+)$")
_ARCHIVE = "https://warp.ndl.go.jp/web/20251203100946/"
# 章の後ろに併載された、告示本文ではない部分の始まり。
_SEPARATE = {
    "SRC-0325": ("chap4.htm", "○文部省告示第273号"),
    "SRC-0338": ("chap4.htm", "○文部省告示第189号"),
    "SRC-0319": ("chap3.htm", "Ⅱ学校教育法（抄），学校教育法施行規則（抄）"),
    "SRC-0337": ("chap4.htm", "昭和47年10月15日発行"),   # 奥付
    "SRC-0342": ("chap5.htm", "○文部省告示第154号"),
    "SRC-0363": ("add.htm", "＜移行措置関係規定＞"),
}
# 表紙・目次、改訂の要点や学校教育法を収録した付録、国研による修正情報。
_NOT_TEXT = {"index.htm", "app.htm", "kyoikuhou.htm", "errata.html"}
# 同梱の「学習指導要領資料」は告示本文と別の文部省著作物。
_EXTRA_PAGES = {"SRC-0330": {"add.htm"}}
_SPLIT_CHAPTER_THREE = {"SRC-0319", "SRC-0321", "SRC-0322", "SRC-0323", "SRC-0324"}
_SUPPLEMENT = {"SRC-0363": "add.htm"}   # 附則だけのページ
# 項目を2段に組むためだけの、1行の表を使うページがある資料。
_COLUMNS = {f"SRC-0{n}" for n in (331, 332, 333, 334, 335, 336, 337, 341, 342, 363)}
# 1989年の版と同じ区分にそろえる教科等の名前。
_NAMES = {
    ("SRC-0341", "小学部"): "各教科（小学部）", ("SRC-0341", "中学部"): "各教科（中学部）",
    ("SRC-0342", "盲学校，聾（ろう）学校及び肢（し）体不自由者又は病弱者を教育する養護学校"): "各教科（視・聴・肢・病）",
    ("SRC-0342", "精神薄弱者を教育する養護学校"): "各教科（知的障害）",
    ("SRC-0342", "道徳（精神薄弱者を教育する養護学校）"): "道徳",
}
# 番号のない見出し（幼稚園教育要領の6領域と、施行期日）
_PLAIN_HEADS = {"SRC-0320": {"健康", "社会", "自然", "言語", "音楽リズム", "絵画製作"}}
_SLUGS = historical.SLUGS | {
    "特別教育活動": "tokubetsu-kyoiku", "学校行事等": "gyoji",
    "各教科以外の教育活動": "kyoiku-katsudo", "英語": "eigo",
    "各教科および養護・訓練以外の教育活動": "kyoiku-katsudo", "道徳および特別活動": "dotoku-tokkatsu",
    "律唱": "rissho", "内容": "naiyo", "指導および指導計画作成上の留意事項": "keikaku",
}


class _Blocks(historical.Blocks):
    """国研のページは、字下げに ul・dir・blockquote を使う。前後の項目が1行につながらないように、そこでも区切る。"""
    _INDENT = ("ul", "ol", "dir", "blockquote")

    def _cut(self, tag):
        if tag in self._INDENT and self.table is None and not self.skip:
            self.flush()

    def handle_starttag(self, tag, attrs):
        self._cut(tag)
        super().handle_starttag(tag, attrs)

    def handle_endtag(self, tag):
        self._cut(tag)
        super().handle_endtag(tag)


def compact(text: str) -> str:
    return re.sub(r"\s", "", text)


def same_heading(a: str, b: str) -> bool:
    """全角と半角の数字、「第」の抜けだけが違う見出しを、同じものとみなす。"""
    a, b = (compact(unicodedata.normalize("NFKC", x)).removeprefix("第") for x in (a, b))
    return a == b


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
    parser = _Blocks()
    parser.feed(contents)
    parser.close()
    parser.flush()
    return [b for b in parser.out if b[0] != "t" or any(c["x"] for r in b[2] for c in r)]


def unfold_columns(blocks: list[tuple]) -> list[tuple]:
    """段組みの表（1行で、どの欄も番号つきの項目で始まる）を、左の段から順に項目へ戻す。"""
    out: list[tuple] = []
    for b in blocks:
        cells = [c["x"] for c in b[2][0] if c["x"]] if b[0] == "t" and len(b[2]) == 1 else []
        if cells and all(any(rx.match(c) for _, rx in historical._MARKERS) for c in cells):
            lines: list[str] = []
            for c in cells:
                for line in c.split("\n"):
                    if any(rx.match(line) for _, rx in historical._MARKERS) or re.match(r"[〔［\[]", line):
                        lines.append(line)
                    else:
                        lines[-1] += line   # 欄の幅で折り返した行
            out += [("p", 0, line) for line in lines]
        else:
            out.append(b)
    return out


def chapter_files(folder, kind: str) -> dict[str, str]:
    """目次に載っている順の {ページ名: 保存ファイル名}。目次にあるのに保存されていない章があれば止める。"""
    if kind == "text":
        pages = [f"{p.stem}.htm" for p in folder.glob("chap*.txt")]
        saved = {p: p.replace(".htm", ".txt") for p in pages}
        pages.sort(key=lambda p: [int(n) for n in re.findall(r"\d+", p)])
    else:
        index = (folder / "00-index.htm").read_text("utf-8-sig")
        pages = list(dict.fromkeys(re.findall(r'(?i)href="([\w-]+\.html?)(?:#[^"]*)?"', index)))
        saved = {p.name[3:]: p.name for p in folder.glob("[0-9][0-9]-chap*.htm")}
        if extra := _SUPPLEMENT.get(folder.name):
            saved |= {p.name[3:]: p.name for p in folder.glob(f"[0-9][0-9]-{extra}")}
    excluded = _NOT_TEXT | _EXTRA_PAGES.get(folder.name, set())
    pages = [p for p in pages if p not in excluded]
    if set(pages) != set(saved):
        raise ValueError(f"目次と保存ファイルが一致しません: {folder.name} {sorted(set(pages) ^ set(saved))}")
    return {p: saved[p] for p in pages}


def read_subjects(folder, kind: str, school: str) -> list[dict]:
    subjects: dict[str, dict] = {}
    for page, file in chapter_files(folder, kind).items():
        part = _CHAPTER_FILE.fullmatch(page)
        if not part and page != _SUPPLEMENT.get(folder.name):
            raise ValueError(f"章の範囲を確認できません: {folder.name}/{page}")
        body = chapter_blocks(folder / file)
        if folder.name in _COLUMNS:
            body = unfold_columns(body)

        # 経過措置の別告示や、法令の抜粋を除く。
        if folder.name in _SEPARATE and page == _SEPARATE[folder.name][0]:
            notice = _SEPARATE[folder.name][1]
            end = next(i for i, (_, _, t) in enumerate(body) if (compact(t) == notice if isinstance(t, str) else compact(t[0][0]["x"]).startswith(notice)))
            body = body[:end]
        if not part:
            subjects["fusoku"] = supplement(body)
            continue
        if len(body) > 1 and isinstance(body[1][2], str) and _HEADING.fullmatch(body[1][2]) and same_heading(body[0][2], body[1][2]):
            body.pop(0)   # ページの題と本文の見出しの重なり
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
        if school == "UpperSecondary" and (name in ("体育", "音楽", "美術", "英語", "理数") or chapter == "3" and name in historical.SPECIALIZED):
            name += "(専門)"
        name = _NAMES.get((folder.name, name), name)
        slug = _SLUGS.get(name, page.removesuffix(".htm"))
        plain = _PLAIN_HEADS.get(folder.name, set()) | {"施行期日"}
        blocks = [(k, level, value) if k != "p" else ("h", 1, value) if compact(value) in plain else heading(value) for k, level, value in body]
        if folder.name in _SPLIT_CHAPTER_THREE and page == "chap3.htm":
            for section_name, section_head, section_blocks in split_sections(blocks):
                subjects[_SLUGS[section_name]] = {"name": section_name, "head": section_head, "body": section_blocks}
            continue
        if folder.name == "SRC-0342" and page == "chap2.htm":
            for section_name, section_head, section_blocks in split_sections(blocks):
                section_name = _NAMES[folder.name, section_name]
                subjects[_SLUGS[section_name]] = {"name": section_name, "head": section_head, "body": section_blocks}
            continue
        if folder.name == "SRC-0342" and page == "chap5.htm":
            at = next(i for i, b in enumerate(body) if isinstance(b[2], str) and compact(b[2]) == "附則")
            subjects["fusoku"] = supplement(body[at:])
            blocks = blocks[:at]
        if slug in subjects and chapter != "1":
            raise ValueError(f"教科等の識別子が重複しています: {slug}")
        if slug in subjects:
            subjects[slug]["body"] += [("h", 1, first), *blocks]
        else:
            subjects[slug] = {"name": name, "head": first, "body": blocks}
    if not subjects:
        raise ValueError(f"告示本文がありません: {folder.name}")
    return [{"slug": slug, "name": s["name"], "sections": historical.sections(slug, [s["head"]], s["body"])}
            for slug, s in sorted(subjects.items(), key=lambda x: x[0] == "fusoku")]


def supplement(body: list[tuple]) -> dict:
    while body and isinstance(body[0][2], str) and compact(body[0][2]) == "附則":
        body = body[1:]
    return {"name": "附則", "head": "附則", "body": [heading(v) if k == "p" else (k, n, v) for k, n, v in body]}


def split_sections(blocks: list[tuple]) -> list[tuple]:
    """1ページに複数の節がある章を、節ごと（道徳、特別教育活動、学校行事等）に分ける。"""
    out: list[tuple] = []
    for b in blocks:
        head = _HEADING.fullmatch(b[2]) if b[0] == "h" else None
        if head and head[1] == "節":
            out.append((compact(head[2]), b[2], []))
        else:
            out[-1][2].append(b)
    return out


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
        subjects = read_subjects(CACHE / "erid" / asset, e["erid"], e["new"]["course"] if "new" in e else "UpperSecondary")
        editions_data.append({"id": e["id"], "asset": asset, "source": _ARCHIVE + original,
                              "abridged": False, "subjects": subjects})
    return {d["id"]: historical.write_edition(d) for d in editions_data}
