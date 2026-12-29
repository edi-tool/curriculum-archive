"""文部科学省が掲載する旧学習指導要領（1989年・1998年改訂）の取り込み。

取得と変換は手元で `python -m pipeline.cli import-historical` を実行したときだけ行い、結果を
data/historical/ に保存する。公開用データの生成（build）は保存済みのJSONだけを読む。
学習指導要領コードのない版なので、項目には本文から計算した独自の識別子を付ける（コードではない）。
"""
import hashlib
import html
import json
import re
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser

from . import CACHE, MANIFEST, ROOT

DATA = ROOT / "data" / "historical"
BASE = "https://www.mext.go.jp/a_menu/shotou/"
_PAGE = re.compile(r"^(old-)?cs/\d{7}$")
SLUGS = {
    "総則": "sosoku", "ねらい及び内容": "nerai", "指導計画作成上の留意事項": "keikaku", "国語": "kokugo", "社会": "shakai",
    "地理歴史": "chireki", "公民": "komin", "算数": "sansu", "数学": "sugaku", "理科": "rika", "生活": "seikatsu", "音楽": "ongaku",
    "図画工作": "zuko", "美術": "bijutsu", "家庭": "katei", "技術・家庭": "gijutsu", "体育": "taiiku", "保健体育": "hotai",
    "芸術": "geijutsu", "外国語": "gaikokugo", "情報": "joho", "農業": "nogyo", "工業": "kogyo", "商業": "shogyo", "水産": "suisan",
    "看護": "kango", "福祉": "fukushi", "家庭(専門)": "katei-senmon", "情報(専門)": "joho-senmon", "理数(専門)": "risu-senmon",
    "体育(専門)": "taiiku-senmon", "音楽(専門)": "ongaku-senmon", "美術(専門)": "bijutsu-senmon", "英語(専門)": "eigo-senmon",
    "その他特に必要な教科": "sonota", "その他特に必要な教材": "sonota", "道徳": "dotoku", "特別活動": "tokkatsu", "自立活動": "jiritsu", "養護・訓練": "yogo",
    "附則": "fusoku", "各教科（小学部）": "shogakubu", "各教科（中学部）": "chugakubu",
    "各教科（視・聴・肢・病）": "kakukyoka", "各教科（知的障害）": "kakukyoka-chiteki",
}
SPECIALIZED = {"家庭", "情報", "理数", "体育", "音楽", "美術", "英語"}  # 高校の専門教科のうち、LODが(専門)を付けて区別するもの
_MARKERS = [("paren", r"[（(][0-9０-９]+[）)]"), ("kana-paren", r"[（(][ア-ン][）)]"), ("alpha-paren", r"[（(][a-zａ-ｚ][）)]"),
            ("circle", r"[①-⑳]"), ("num", r"[0-9０-９]+(?=[　 ])"), ("kana", r"[ア-ン](?=[　 ])"), ("alpha", r"[a-zａ-ｚ](?=[　 ])")]
_MARKERS = [(k, re.compile(p)) for k, p in _MARKERS]


def editions() -> list[dict]:
    return json.loads((MANIFEST / "historical-editions.json").read_text("utf-8"))["editions"]


def date_fixes() -> dict[str, str]:
    return {f["id"]: f["date"] for f in json.loads((MANIFEST / "historical-editions.json").read_text("utf-8"))["date_fixes"]}


def load(edition_id: str) -> dict:
    return json.loads((DATA / f"{edition_id}.json").read_text("utf-8"))


# --- 取得
def page(key: str) -> str:
    if not _PAGE.match(key):
        raise ValueError(f"許可していないページ: {key}")
    p = CACHE / "mext" / (key.replace("/", "_") + ".html")
    if not p.exists():
        p.parent.mkdir(parents=True, exist_ok=True)
        req = urllib.request.Request(BASE + key + ".htm", headers={"User-Agent": "curriculum-archive"})
        with urllib.request.urlopen(req, timeout=30) as r:
            p.write_bytes(r.read())
        time.sleep(0.3)
    return p.read_text("utf-8")


def main_part(raw: str) -> str:
    """本文の領域だけを取り出し、コメントを除く。"""
    s = raw[raw.index('id="contentsMain"'):]
    s = s.split('class="contact"')[0].split("-- 登録")[0]
    return re.sub(r"(?s)<!--.*?-->", "", s[s.index(">") + 1:])


def title(raw: str) -> str:
    return clean(re.sub(r"<[^>]+>", "", re.search(r"(?s)<h1>(.*?)</h1>", main_part(raw)).group(1)))


def children(key: str, roots: set[str]) -> list[str]:
    ks = re.findall(r'href="/a_menu/shotou/((?:old-)?cs/\d{7})\.htm', main_part(page(key)))
    return [k for k in dict.fromkeys(ks) if k not in roots and k != key]


def clean(t: str) -> str:
    """HTML上の改行と字下げだけを除く。文中の全角空白と文字は変えない。"""
    t = re.sub(r"[ \t\r\n\xa0]+", " ", html.unescape(t))
    return re.sub(r"^[ 　]+|[ 　]+$", "", re.sub(r" ?　 ?", "　", t))


_BR = "\0"


def cell_text(t: str) -> str:
    """表のセル。原典の改行（br）は値の区切りなので残し、HTMLソースの改行だけを除く。"""
    return "\n".join(x for x in (re.sub(r"^[\s　]+|[\s　]+$", "", re.sub(r"\s*\n\s*", "", x)) for x in t.split(_BR)) if x)


# --- HTML -> (種別, 内容) の列
class Blocks(HTMLParser):
    """見出し・行・表を掲載順に並べる。リンク一覧（目次）は読み飛ばす。"""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out: list[tuple] = []
        self.buf = ""
        self.head = 0
        self.skip = 0
        self.table: list | None = None
        self.cell: dict | None = None

    def flush(self):
        t = clean(self.buf)
        self.buf = ""
        if t and not self.skip:
            self.out.append(("h", self.head, t) if self.head else ("p", 0, t))

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in ("ul", "dl") and "arrow" in (a.get("class") or ""):
            self.flush()
            self.skip += 1
        elif self.skip:
            self.skip += tag in ("ul", "dl")
        elif self.table is not None:
            if tag == "tr":
                self.table.append([])
            elif tag in ("td", "th"):
                self.cell = {"x": "", "r": int(a.get("rowspan") or 1), "c": int(a.get("colspan") or 1), "h": tag == "th"}
                self.table[-1].append(self.cell)
            elif tag in ("br", "p", "li", "div") and self.cell is not None:
                self.cell["x"] += _BR
        elif tag == "table":
            self.flush()
            self.table = []
        elif re.fullmatch(r"h[1-6]", tag):
            self.flush()
            self.head = int(tag[1])
        elif tag in ("p", "br", "li", "div", "center", "dt", "dd", "pre"):
            self.flush()
        elif tag == "img" and "artimage" in (a.get("src") or ""):
            self.buf += f"［数式：{a['alt']}］" if a.get("alt") and not a["alt"].startswith("数式") else "［数式は原典を参照］"

    def handle_endtag(self, tag):
        if self.skip:
            self.skip -= tag in ("ul", "dl")
            self.buf = ""
        elif self.table is not None:
            if tag == "table":
                rows = [[{k: v for k, v in {"x": cell_text(c["x"]), "r": c["r"], "c": c["c"], "h": c["h"]}.items()
                          if k == "x" or (k == "h" and v) or (k in "rc" and v != 1)} for c in r] for r in self.table if r]
                self.out.append(("t", 0, rows))
                self.table = self.cell = None
        elif re.fullmatch(r"h[1-6]", tag):
            self.flush()
            self.head = 0
        elif tag in ("p", "li", "div", "center", "dt", "dd", "pre"):
            self.flush()

    def handle_data(self, data):
        if self.cell is not None:
            self.cell["x"] += data
        elif self.table is None:
            self.buf += data


def blocks(key: str) -> list[tuple]:
    p = Blocks()
    p.feed(re.sub(r"(?s)<h1>.*?</h1>", "", main_part(page(key))))
    p.flush()
    return p.out


# --- 章立て
def parts(t: str) -> list[str]:
    """「第2章　各教科　第3節　算数」を ["第2章　各教科", "第3節　算数"] に分ける。"""
    return [x.strip("　 ") for x in re.split(r"[　 ]+(?=第[0-9０-９]+(?:[章節款]|[　 ]))", t)]


def bare(t: str) -> str:
    return re.sub(r"^第[0-9０-９]+[章節款]?[　 ]*", "", t)


def subject_name(school: str, year: int, path: list[str]) -> str:
    last = bare(path[-1])
    if school == "snes-upper" and path[0].startswith("第2章"):
        sec = next((p for p in path if re.match(r"第[0-9０-９]+節", p)), "")
        return "各教科（視・聴・肢・病）" if "肢体不自由者" in sec else "各教科（知的障害）"
    if last in ("小学部", "中学部"):
        return f"各教科（{last}）"
    if last.startswith("道徳"):
        return "道徳"
    if school == "upper-secondary" and last in SPECIALIZED and (
            path[0].startswith("第3章") or (year == 1989 and last in ("理数", "体育", "音楽", "美術", "英語"))):
        return f"{last}(専門)"
    return bare(path[0]) if path[0].startswith("第1章") else last


def subject_pages(root: str, roots: set[str]) -> list[tuple[list[str], list[tuple]]]:
    """[(章・節の見出しの列, 本文の列)]。1ページに全章がある版は章の見出しで分ける。"""
    kids = children(root, roots)
    if not kids:
        out: list = []
        for b in blocks(root):
            if b[0] == "h" and re.match(r"第[0-9０-９]+章", b[2]):
                out.append((parts(b[2]), []))
            elif out and b[0] == "h" and bare(out[-1][0][0]) == "各教科" and re.match(r"第[0-9０-９]+節", b[2]):
                out.append(([out[-1][0][0], b[2]], []))
            elif out:
                out[-1][1].append(b)
        return [x for x in out if x[1]]
    out = []
    for k in kids:
        head, sub = parts(title(page(k))), children(k, roots)
        if not sub:
            out.append((head, blocks(k)))
        elif "各教科" == bare(head[-1]):
            out += [(head + parts(title(page(s))), blocks(s)) for s in sub]
        else:  # 総則の節、専門教科の科目など。1つの教科等としてつなぐ
            body, prev = [], []
            for s in sub:
                ps = parts(title(page(s)))
                body += [("h", 1 if re.match(r"第[0-9０-９]+[節款]", x) else 2, x) for x in ps if x not in prev and x not in head]
                body += [(b[0], b[1] + 1, b[2]) if b[0] == "h" else b for b in blocks(s)]
                prev = ps
            out.append((head, body))
    return out


def short(p: str) -> str:
    """パンくず用に見出しを短くする。"""
    return p if len(p) <= 16 else p[:15] + "…"


def grade(t: str) -> str:
    m = re.fullmatch(r"[〔［\[]?((?:第[1-6１-６]学年)(?:(?:及び|から|・|、)第[1-6１-６]学年)*)(?:まで)?[〕］\]]?", t)
    if not m:
        return ""
    g = [int(x) for x in re.findall(r"第([1-6１-６])学年", m.group(1))]
    return "・".join(map(str, range(g[0], g[-1] + 1)))


def sections(slug: str, heads: list[str], body: list[tuple]) -> list[dict]:
    """見出しの段と番号の種類から深さを決める。"""
    out: list[dict] = []
    seen: dict[str, int] = {}
    trail: list[tuple[int, str]] = []     # (見出しの段, 見出し)
    marks: list[tuple[str, str]] = []     # (番号の種類, 番号)
    gr = ""

    def add(t: str, d: int, path: list[str], **kw):
        base = "/".join(path) + "|" + t
        seen[base] = n = seen.get(base, 0) + 1
        s = {"c": f"{slug}-{hashlib.sha1(f'{base}|{n}'.encode()).hexdigest()[:8]}", "t": t, "d": d}
        if len(path) > 1 or path:
            s["p"] = " / ".join(path)
        if gr:
            s["g"] = gr
        out.append(s | kw)

    add(heads[-1], 0, [heads[-1]], h=1)
    for kind, lv, t in body:
        if kind == "h":
            while trail and trail[-1][0] >= lv:
                trail.pop()
            trail.append((lv, t))
            marks = []
            gr = next((g for g in (grade(x) for _, x in reversed(trail)) if g), "")
            add(t, len(trail), [heads[-1], *(x for _, x in trail)], h=1)
            continue
        path = [heads[-1], *(x for _, x in trail)]
        if kind == "t":
            add("　".join(c["x"].replace("\n", "　") for r in t for c in r if c["x"]), len(trail) + 1, [*path, "表"], tb=t)
            continue
        hit = next(((k, m.group()) for k, rx in _MARKERS if (m := rx.match(t))), None)
        if hit:
            kinds = [k for k, _ in marks]
            marks = marks[:kinds.index(hit[0])] if hit[0] in kinds else marks
            marks.append(hit)
            add(t, len(trail) + len(marks), [*path, *(m for _, m in marks)])
        else:
            add(t, len(trail) + 1, [*path, "本文"])
    return out


def convert(e: dict, roots: set[str]) -> dict:
    school, year = re.match(r"(.+?)-(\d{4})-", e["id"]).groups()
    subjects: dict[str, dict] = {}
    for heads, body in subject_pages(e["page"], roots):
        name = subject_name(school, int(year), heads)
        slug = SLUGS[name]
        s = subjects.setdefault(name, {"slug": slug, "name": name, "chunks": []})
        s["chunks"].append((heads, body))
    out = []
    for s in subjects.values():
        heads, body = s["chunks"][0]
        if len(s["chunks"]) > 1:   # 節の下の款をつなぐ
            heads = heads[:-1]
            body = [b for hs, bs in s["chunks"] for b in [("h", 1, hs[-1]), *((x[0], x[1] + 1, x[2]) if x[0] == "h" else x for x in bs)]]
        out.append({"slug": s["slug"], "name": s["name"], "sections": sections(s["slug"], heads, body)})
    raw = main_part(page(e["page"]))
    return {"id": e["id"], "asset": e["asset"], "source": f"{BASE}{e['page']}.htm", "abridged": "概要版" in raw, "subjects": out}


def import_all() -> dict[str, tuple[int, int]]:
    es = [e for e in editions() if "page" in e]
    roots = {e["page"] for e in es}
    first = [k for e in es for k in [e["page"]]]
    with ThreadPoolExecutor(3) as ex:  # 相手のサーバーに負担をかけない並列数
        while first:
            first = [c for cs in ex.map(lambda k: children(k, roots), first) for c in cs]
    return {e["id"]: write_edition(convert(e, roots)) for e in es}


def write_edition(d: dict) -> tuple[int, int]:
    DATA.mkdir(parents=True, exist_ok=True)
    head = json.dumps({k: v for k, v in d.items() if k != "subjects"}, ensure_ascii=False)[:-1]
    subs = ",\n".join(json.dumps({"slug": s["slug"], "name": s["name"]}, ensure_ascii=False)[:-1] + ', "sections": [\n'
                      + ",\n".join(json.dumps(x, ensure_ascii=False, separators=(",", ":")) for x in s["sections"]) + "\n]}" for s in d["subjects"])
    (DATA / f"{d['id']}.json").write_text(f'{head}, "subjects": [\n{subs}\n]}}\n', "utf-8", newline="\n")
    return len(d["subjects"]), sum(len(s["sections"]) for s in d["subjects"])
