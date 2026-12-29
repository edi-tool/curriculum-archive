"""文部科学省の学習指導要領解説（PDF）を、章・節ごとの文章に変換する。手元で一度だけ動かし、結果の data/commentary/ をコミットする。

載せるのは解説の地の文と、枠で囲んで引かれた学習指導要領の文だけ。図・写真・表・付録・協力者名簿・出典の付いた部分は載せず、
原典PDFのページへ案内する。PyMuPDFは公開データの生成には要らないので、依存には入れず `uv run --with pymupdf` で使う。
対象の冊・PDFのSHA-256・本文の範囲（ページ）は manifest/commentary.json に置く。
"""
import hashlib
import json
import os
import re
import time
import unicodedata
import urllib.request
from bisect import bisect_right
from collections import Counter
from difflib import SequenceMatcher
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from . import CACHE, MANIFEST, ROOT
from .normalize import normalize

DATA = ROOT / "data" / "commentary"
BASE = "https://www.mext.go.jp/"
KINDS = {"t", "q", "x", "h"}   # 地の文 / 枠で引いた学習指導要領 / 省いた図・表・式 / 見出し
LONG = 40_000   # これより長い節は、中の見出しでさらに分ける（1ページに全部を並べると開くのが遅いため）

# 原典PDFの文字情報の癖を直す。最後の行は、見出しの (1)(2)… が別の文字として記録されている冊（高・芸術編、家庭編、中・音楽編）のため
FIX = str.maketrans({**{chr(c): "" for c in range(32)}, "\t": "　", "\u2002": " ", "\u2003": "　", "\xad": "", "\u1cc0": "", "ᵣ": "", "\u2007": " ",
                       "㆒": "1", "㆓": "2", "叅": "3", "㆕": "4", "⓹": "5", "⓺": "6", "⎝": "（", "⎠": "）", "⽛": "「", "⽜": "」", "❞": "（ｱ）", "❟": "（ｲ）", "❠": "（ｳ）", "❡": "（ｴ）"})
GOTHIC = re.compile(r"Kaku|Goth|MidashiGo|ShinGo|Sans|FutoGo|ゴシック|ｺﾞｼｯｸ", re.I)
_END = re.compile(r"[。．」）』】〕:：]$")
_ENUM = r"(?:[(（][0-9０-９ｱ-ﾝア-ンa-zａ-ｚあ-んⅰ-ⅹ]{1,2}[)）]|[⑴-⒇①-⑳㋐-㋾ⓐ-ⓩ⒜-⒵]|[アイウエオカキクケコサシスセソタチツテト](?=[　 ．])|[0-9０-９]{1,2}(?=[　 ])|[・○●◎◇◆■□※〔［【<〈])"
START = re.compile(r"^[　 ]*" + _ENUM)
LEVELS = [(1, re.compile(r"^第[0-9０-９一二三四五]{1,2} ?部")), (2, re.compile(r"^第[0-9０-９一二三四五六七八九十]{1,3} ?章|^序[　 ]*章$")), (3, re.compile(r"^第[0-9０-９一二三四五六七八九十]{1,3} ?節|^〔第[1-6１-６]学年[^〕]*〕$|^［保健分野］$")),
          (4, re.compile(r"^(?:[0-9０-９]{1,2}(?=[　 ])|第[0-9０-９]{1,2}(?=[　 ]))")), (5, re.compile(r"^(?:[(（][0-9０-９]{1,2}[)）]|[⑴-⒇]|[A-ZＡ-Ｚ](?=[　 ]))")),
          (6, re.compile(r"^[ア-ン](?=[　 ])")), (7, re.compile(r"^(?:[(（][ｱ-ﾝア-ン]{1,2}[)）]|[㋐-㋾])"))]


def level(text: str) -> int:
    return next((n for n, r in LEVELS if r.match(text)), 8)


def join(parts: list[str]) -> str:
    """行をつなぐ。英単語どうしの間だけ空白を補う。"""
    out = ""
    for p in parts:
        if out and re.search(r"[A-Za-z,.;:!?]$", out) and re.match(r"[A-Za-z]", p):
            out += " "
        out += p
    return out


def font(name: str) -> str:
    """書体の名前。シフトJISのまま記録されたもの（ＭＳゴシックなど）は読める形に直す。"""
    try:
        return name.encode("latin-1").decode("cp932")
    except UnicodeError:
        return name


def clean(text: str) -> str:
    return re.sub(r"^[　 ]+|[　 ]+$", "", text.translate(FIX))


CIRCLED = dict(zip("アイウエオカキクケコサシスセソタチツテトナニヌネノ", "㋐㋑㋒㋓㋔㋕㋖㋗㋘㋙㋚㋛㋜㋝㋞㋟㋠㋡㋢㋣㋤㋥㋦㋧㋨"))


def page_dict(page, raw: bool = False) -> list[dict]:
    """文字の並び。括弧つきの仮名を1字にした字形（Adobe-Japan1の10030〜10125番）は、文字情報では裸の仮名になるので括弧を補う。"""
    marks = {(round(c[2][0]), round(c[2][1])) for s in page.get_texttrace() for c in s["chars"] if 10030 <= c[1] <= 10125 and "ぁ" <= chr(c[0]) <= "ヶ"}
    if not marks and not raw:
        return page.get_text("dict")["blocks"]
    blocks = page.get_text("rawdict")["blocks"]
    for b in blocks:
        for l in b.get("lines", []):
            for s in l["spans"]:
                chars = [c | {"c": x} for c in s["chars"] for x in (f"（{c['c']}）" if (round(c["origin"][0]), round(c["origin"][1])) in marks else c["c"])]
                s["chars"], s["text"] = chars, "".join(c["c"] for c in chars)
    return blocks


def fractions(rows: list[dict]) -> list[dict]:
    """文の中で上下に組まれた分数を「1/2」の形にして文に戻す。上下がそろわないものは触らない。"""
    small = [r for r in rows if re.fullmatch(r"[　 ]*[0-9０-９a-zA-Z□△○]{1,4}[　 ]*", r["t"])]
    used: set[int] = set()
    for u in small:
        um = (u["y0"] + u["y1"]) / 2
        for d in small:
            dm = (d["y0"] + d["y1"]) / 2
            if id(u) in used or id(d) in used or not 7 < dm - um < 20 or min(u["x1"], d["x1"]) - max(u["x0"], d["x0"]) < 2:
                continue
            mid, x = (um + dm) / 2, min(u["x0"], d["x0"])
            host = next((r for r in rows if r["cx"] and r not in (u, d) and len(r["t"].strip()) > 3 and abs((r["y0"] + r["y1"]) / 2 - mid) < 4 and r["x0"] - 24 < x < r["x1"] + 14), None)
            if host is None:
                continue
            i = next((k for k, c in enumerate(host["cx"]) if c > x), len(host["cx"]))
            while i and host["t"][i - 1] in " 　" and host["cx"][i - 1] > x - 6:
                i -= 1
            text = f"{u['t'].strip()}/{d['t'].strip()}"
            host["t"] = host["t"][:i] + text + host["t"][i:]
            host["cx"] = host["cx"][:i] + [x] * len(text) + host["cx"][i:]
            host["x0"], host["x1"] = min(host["x0"], x), max(host["x1"], u["x1"], d["x1"])
            used |= {id(u), id(d)}
    return [r for r in rows if id(r) not in used]


def page_lines(page, formula: bool = False, big: float = 13) -> list[dict]:
    """本文の枠の中にある横書きの行。端の章見出し（つめ）とページ番号は除く。"""
    h, rows = page.rect.height, []
    for b in page_dict(page, formula):
        for l in b.get("lines", []):
            spans = [s for s in l["spans"] if s["text"].strip("\u3000 \t\x01\x03\x07\x08")]
            if not spans or l["dir"][0] < 0.9:
                continue
            x0, y0, x1, y1 = l["bbox"]
            if x1 < (50 if big > 13 else 78) or x0 > 524 or y0 > h * 0.94:
                continue
            if big > 13 and y0 > h * 0.9 and re.fullmatch(r"[0-9 ]+", "".join(s["text"] for s in spans)):
                continue  # 余白のせまい冊のページ番号
            main = max(spans, key=lambda s: len(s["text"]))
            if main["size"] < 7.4 and len(spans) == 1 and all("ぁ" <= c <= "ん" for c in main["text"].strip()):
                continue  # ふりがな
            rows.append({"x0": min(s["bbox"][0] for s in spans), "y0": y0, "x1": x1, "y1": y1, "size": main["size"],
                         "bold": main["size"] > big or sum(len(s["text"]) for s in spans if GOTHIC.search(font(s["font"]))) > 0.6 * sum(len(s["text"]) for s in spans),
                         "t": "".join(s["text"] for s in l["spans"]) if formula else "".join(s["text"] for s in l["spans"]).translate(FIX),
                         "cx": [c["bbox"][0] for s in l["spans"] for c in s["chars"]] if formula else []})
    if formula:
        rows = fractions(rows)
        for r in rows:
            r["t"] = r["t"].translate(FIX)
    rows.sort(key=lambda r: r["y0"] + r["y1"])
    line = base = 0
    for r in rows:  # 高さがほぼ同じものを同じ行とみなし、左から並べる
        mid = (r["y0"] + r["y1"]) / 2
        if mid - base > 3.5:
            line, base = line + 1, mid
        r["n"] = line
    rows.sort(key=lambda r: (r["n"], r["x0"]))
    out: list[dict] = []
    for r in rows:  # 同じ高さで切れている行を1行に戻す
        p = out[-1] if out else None
        if p and r["t"].startswith("◯") and p["t"][-1:] in CIRCLED and abs(p["y0"] - r["y0"]) < 7 and abs(r["x0"] - p["x1"] + p["size"]) < 4:
            p["t"], p["x1"] = p["t"][:-1] + CIRCLED[p["t"][-1]] + r["t"][1:], r["x1"]  # 丸と仮名を重ねて印刷した文字
        elif p and abs((p["y0"] + p["y1"]) - (r["y0"] + r["y1"])) < 7 and r["x0"] >= p["x1"] - 3:
            gap = r["x0"] - p["x1"]
            p["t"] += ("　" if gap > p["size"] * 0.8 and not p["t"].endswith("　") else "") + r["t"].lstrip("　 " if gap > p["size"] * 0.8 else "")
            p["bold"], p["x1"], p["y1"] = p["bold"] and r["bold"], r["x1"], max(p["y1"], r["y1"])
        else:
            out.append(r)
    return out


def rules(page, edge: tuple[float, float] = (66, 528)) -> list[tuple]:
    """罫線（細い線・細い長方形・枠の辺）を (x0, y0, x1, y1) で返す。"""
    out = []
    for d in page.get_drawings():
        for it in d["items"]:
            if it[0] == "l":
                out.append((min(it[1].x, it[2].x), min(it[1].y, it[2].y), max(it[1].x, it[2].x), max(it[1].y, it[2].y)))
            elif it[0] in ("re", "qu"):   # quは、わずかに傾いて描かれた長方形
                x0, y0, x1, y1 = it[1].normalize() if it[0] == "re" else it[1].rect
                if x0 < 0 or y0 < 0:
                    continue  # 紙の外の裁ち落とし線
                if min(x1 - x0, y1 - y0) < 2.5:
                    out.append((x0, y0, x1, y1))
                elif d.get("color") is not None or (d.get("fill") and min(d["fill"]) < 0.97):
                    out += [(x0, y0, x1, y0), (x0, y1, x1, y1), (x0, y0, x0, y1), (x1, y0, x1, y1)]
    return [r for r in out if r[2] > edge[0] and r[0] < edge[1] and (r[2] - r[0] < 3) != (r[3] - r[1] < 3) and max(r[2] - r[0], r[3] - r[1]) > 8]


def areas(page, edge: tuple[float, float] = (66, 528)) -> tuple[list, list]:
    """(指導要領を引いた1つの枠, 表・図) の範囲。つながった罫線を1組にし、中に縦線があれば表とみなす。"""
    groups: list[list] = []
    for r in sorted(set(tuple(round(v, 1) for v in r) for r in rules(page, edge)), key=lambda r: r[1]):
        hit = [g for g in groups if r[0] <= g[0][2] + 3 and r[2] >= g[0][0] - 3 and r[1] <= g[0][3] + 3 and r[3] >= g[0][1] - 3]
        box, rs = list(r), [r]
        for g in hit:
            box = [min(box[0], g[0][0]), min(box[1], g[0][1]), max(box[2], g[0][2]), max(box[3], g[0][3])]
            rs += g[1]
            groups.remove(g)
        groups.append([box, rs])
    quote, table = [], []
    for (x0, y0, x1, y1), rs in groups:
        if x1 - x0 < 60 or y1 - y0 < 10:
            continue  # 下線や区切り線
        inner = [r for r in rs if r[2] - r[0] < 3 and x0 + 8 < r[0] < x1 - 8 and r[3] - r[1] > 8]
        (table if inner or x1 - x0 < 250 else quote).append((x0, y0, x1, y1))
    w = page.rect.width * page.rect.height
    for im in page.get_image_info():
        x0, y0, x1, y1 = im["bbox"]
        if (x1 - x0) * (y1 - y0) > w * 0.01 and x1 > 70 and x0 < 525:
            table.append(im["bbox"])
    return quote, table


def inside(r: dict, boxes: list) -> bool:
    x, y = (r["x0"] + r["x1"]) / 2, (r["y0"] + r["y1"]) / 2
    return any(b[0] - 2 <= x <= b[2] + 2 and b[1] - 2 <= y <= b[3] + 2 for b in boxes)


def convert(path, first: int, last_page: int, formula: bool = False, large: bool = False) -> list[dict]:
    """[{p: PDFのページ, k: h見出し/t文/q引用枠/x省いた図表, l: 見出しの段, t: 文}]

    large は、本文が14ポイントで余白のせまい冊（幼稚園）。大きさだけでは見出しと本文を分けられないので、書体で分ける。
    """
    import pymupdf
    doc, blocks = pymupdf.open(path), []
    big, edge = (15, (50, 545)) if large else (13, (66, 528))
    sizes = Counter()
    pages = []
    for n, page in enumerate(doc, 1):
        ls = page_lines(page, formula, big)
        pages.append((n, page, ls))
        for r in ls:
            if not r["bold"]:
                sizes[round(r["size"] * 2) / 2] += len(r["t"])
    body = max((s for s in sizes if s >= 10), key=lambda s: sizes[s])
    for n, page, ls in pages[first - 1:last_page]:   # 前付け・目次・付録・参考資料・名簿は範囲の外
        quote, table = areas(page, edge)
        if large:   # この冊に表はない。かぎかっこの線がある枠も、教育要領を引いた枠
            quote, table = quote + table, []
        col = Counter(round(r["x0"]) for r in ls if r["x1"] - r["x0"] > 300 and not inside(r, quote + table))
        left = min((x for x, c in col.items() if c >= 2), default=min((r["x0"] for r in ls), default=0))
        right = max((r["x1"] for r in ls if not inside(r, table)), default=0)
        omitted = set()
        prev = None
        for r in ls:
            box = next((i for i, b in enumerate(table) if inside(r, [b])), None) if r["size"] < big or level(clean(r["t"])) > 4 else None
            if box is not None or (r["size"] < body - 1.6 and not r["bold"] and not inside(r, quote)):
                if box not in omitted and not (blocks and blocks[-1]["k"] == "x" and blocks[-1]["p"] == n):
                    blocks.append({"p": n, "k": "x"})
                omitted.add(box)
                prev = None
                continue
            t = clean(r["t"])
            if not t:
                continue
            q = inside(r, quote)
            if large and q and not r["bold"]:
                q = False  # 枠で囲んだ、解説の側の説明
            k = "q" if q else "h" if r["bold"] else "t"
            last = blocks[-1] if blocks else None
            near = last is not None and prev is not None and r["y0"] - prev["y1"] < body * 1.3
            if k == "h" and near and last["k"] == "t" and last["_r"] and not _END.search(last["t"]) and r["size"] < big:
                k = "t"  # 文の途中が太字になっている行
            if large and k == "h" and last and last["k"] == "t" and last["t"].count("（") > last["t"].count("）"):
                k = "t"  # 「（第２章 第２節を参照）」のような、かっこの中の太字
            if k == "t" and near and last["k"] == "h" and last["l"] == 8 and last["_r"] and r["x0"] < left + body * 0.7 and not _END.search(last["t"]) and prev["size"] < big:
                last["k"] = "t"  # 太字で始まる段落
                del last["l"]
            indent = len(r["t"]) - len(r["t"].lstrip("　 ")) > 0 or r["x0"] > left + body * 0.7
            cont = False
            if last and last["k"] == k and last["p"] >= n - 1:
                if k == "h" and last["l"] <= 3 and level(t) == 8 and r["size"] > big and prev is not None and prev["size"] > big:
                    cont = True  # 章・節の題の折り返し
                elif k == "h":
                    cont = prev is not None and r["y0"] - prev["y1"] < body * 1.1 and level(t) == 8 and not START.match(t) and prev["x1"] > right - body * 2.5
                else:
                    full = last["_r"]  # 前の行が右端まで届いているか
                    cont = full and not (START.match(t) and _END.search(last["t"])) and not (indent and _END.search(last["t"]) and r["x0"] > last["_x"] - 1)
                    cont = cont or (not _END.search(last["t"]) and full)
                    cont = cont or (large and k == "t" and last["t"].count("（") > last["t"].count("）") and not START.match(t))
            if cont and not (large and (re.match(r"[ア-ン]．", t) or (t.startswith("・") and last["t"].endswith("こと")))):
                last["t"] = join([last["t"], t])
            else:
                blocks.append({"p": n, "k": k, "t": t} | ({"l": level(t)} if k == "h" else {}))
                last = blocks[-1]
            rr = right
            if q:
                rr = next(b[2] for b in quote if inside(r, [b])) - body * 0.9
            last["_r"], last["_x"] = r["x1"] > rr - body * 1.6, r["x0"]
            prev = r
    out: list[dict] = []
    for b in blocks:
        b = {k: v for k, v in b.items() if k[0] != "_"}
        if "t" in b:
            b["t"] = re.sub(r"(?<=[ぁ-んァ-ヶ一-龥，。、])ｌ(?=[ぁ-んァ-ヶ一-龥，。、])", "１", b["t"])  # 原典PDFの文字情報の誤り
            if formula:
                b["t"] = re.sub(r"(，|^[(（][ｱ-ﾝア-ン][)）])[　 ]*(?=，)", r"\1〔式は原典を参照〕", b["t"])   # 取り出せなかった式を、黙って抜かない
            if not re.search(r"[ぁ-んァ-ヶ一-龥々]|[A-Za-z]{3}", b["t"]):
                b = {"p": b["p"], "k": "x"}   # 分数・筆算・記号だけが残った断片。形が崩れているので載せない
        if large and b["k"] == "h":
            b["t"] = re.sub(r"[　 ]{2,}", "　", b["t"])
        if b["k"] == "h" and b["l"] <= 4 and re.match(r"[第0-9０-９]", b["t"]):
            b["t"] = re.sub(r"^(第[0-9０-９一二三四五六七八九十]+) ?([部章節])[　 ]*", r"\1\2　", b["t"]).strip("　 ")
            no, _, name = b["t"].partition("　")
            b["t"] = f"{no}　{re.sub(r'(?<=[一-龥ぁ-んァ-ヶ])　+(?=[一-龥ぁ-んⅠ-Ⅲ])', '', name)}".strip("　")   # 「音　楽　Ⅰ」のような字間の空き
        if b["k"] == "h" and b["l"] == 2 and b["t"][0] == "序":
            b["t"] = "序章"
        if b["k"] == "x" and out and out[-1]["k"] == "x" and out[-1]["p"] == b["p"]:
            continue
        out.append(b)
    return out


# --- 節に分ける
def size(blocks: list[dict]) -> int:
    return sum(len(b.get("t", "")) for b in blocks)


def divide(blocks: list[dict], pattern: str) -> list[list[dict]]:
    """決まった形の見出しの前で区切る。見出しだけの短い前置きは、次の節の頭に付ける。"""
    out: list[list[dict]] = [[]]
    for b in blocks:
        if b["k"] == "h" and b["l"] <= 5 and re.match(pattern, b["t"]) and size(out[-1]) > 400:
            out.append([])
        out[-1].append(b)
    return out


def sections(blocks: list[dict], parts: list[str]) -> list[dict]:
    """[{n: 番号, h: [部, 章, 節, 見出し], p: 先頭のページ, b: [[ページ, 種類, 段, 文]]}]"""
    pieces = [blocks]
    for n, pattern in enumerate((r"第.+?[章節]|〔第|［保健", r"[0-9０-９]|第", r"[A-ZＡ-Ｚ]", r"[(（⑴-⒇]")):   # 長い節だけ、さらに小さい見出しで区切る
        pieces = [x for piece in pieces for x in (divide(piece, pattern) if n == 0 or size(piece) > LONG else [piece])]
    out, part, no = [], 0, 0
    now = {2: "", 3: "", 3.5: "", 4: "", 5: "", 5.5: ""}   # 3.5は節の中の〔第3学年及び第4学年〕などの区切り
    for piece in pieces:
        head: list[str] = []
        for b in piece:
            lv = b.get("l", 0)
            if b["k"] == "h" and 2 <= lv <= 5:
                if lv == 2:
                    found = re.search(r"[0-9]+", b["t"].translate(str.maketrans("０１２３４５６７８９", "0123456789")))
                    m = int(found.group()) if found else 0   # 序章
                    part, no = part + (m < no), m
                lv = 3.5 if lv == 3 and b["t"][0] in "〔［" else 5.5 if lv == 5 and b["t"][0] in "(（⑴⑵⑶⑷⑸⑹⑺⑻⑼⑽" else lv
                now = {k: b["t"] if k == lv else "" if k > lv else v for k, v in now.items()}
            elif not head and b["k"] in "tq":
                first = piece[0].get("l", 0)
                head = [parts[part] if parts else "", now[2], now[3], now[3.5], now[4] if first >= 4 else "", now[5] if first == 5 else "",
                        now[5.5] if first == 5 and piece[0]["t"][0] in "(（⑴⑵⑶⑷⑸⑹⑺⑻⑼⑽" else ""]
        out.append({"n": len(out) + 1, "h": [h for h in head if h], "p": piece[0]["p"], "b": [[b["p"], b["k"], b.get("l", 0), b.get("t", "")] for b in piece]})
    if parts and part != len(parts) - 1:
        raise ValueError(f"編の数が合いません: {part + 1} / {parts}")
    return out


# --- 学習指導要領の項目との対応
def bare(text: str) -> str:
    """照合用の文字列。冒頭の番号と、本文の前に付いた題の行を除く。"""
    return normalize(re.sub(r"^[　 ]*(?:第[0-9０-９]+(?=[　 ])|" + _ENUM[3:], "", text.strip().split("\n")[-1]))


_GRADE = re.compile(r"第([1-9])学年")
_FIELD = re.compile(r"(地理|歴史|公民|体育|保健|技術|家庭)的?分野")
_NUMBER = re.compile(r"(?:第?[0-9]*[章節款編]?|[ア-ンa-z])(?:目標|内容)?")   # 正規化したあとの、文の前の番号と題
_COURSE = re.compile(r"第2款 / 第[0-9]+( / .*)?$")
_ITEMS = re.compile(r"[　 ]+(?=[（(][0-9０-９]{1,2}[　 ]*[）)]|・)")
NEAR = 0.8        # 文どうしの近さの下限
SKIP = 4.0        # 結ばずにおくことの重さ。遠くへ飛ぶ・戻るより軽くなければ結ばない


def _context(heads: list[str], pattern: re.Pattern) -> set[str]:
    """見出しのうち、いちばん内側で学年（分野）に触れているものを読む。"""
    for h in reversed(heads):
        if found := pattern.findall(unicodedata.normalize("NFKC", h).replace(" ", "")):
            return set(found)
    return set()


def _candidates(items: list[dict], secs: list[dict]) -> list[list[tuple[int, float, int, int, bool]]]:
    """項目ごとの、文が一致する箇所 [(位置, 近さ, 節, 番目, 学年などが合うと確かめたか)]。

    枠や見出しの先頭から始まり、文の全体が近く、学年・分野・科目が食いちがわないものだけを残す。
    """
    names, now = [], ""   # 高校の科目。「第2款 / 第1」の題が科目名で、続く項目はその科目のもの
    for item in items:
        if m := _COURSE.search(item.get("p", "")):
            now = bare(item["t"]) if not m.group(1) else now
        else:
            now = ""
        names.append(now)
    courses = {n for n in names if n}
    text, blocks = "", []
    for s in secs:
        inner: list[str] = []
        course = {bare(re.sub(r"^第[　 ]*[0-9０-９]+[　 ]*節", "", h)) for h in s["h"]} & courses
        for i, b in enumerate(s["b"]):
            if b[1] == "h" and len(b[3]) <= 24:   # 長いものは、見出しの形で引いた項目の文
                inner.append(b[3])
            if b[1] in "qh":
                heads = [*s["h"], *inner]
                for piece in _ITEMS.split(b[3]):   # 「（1）独唱　（2）合唱」のように、1行に並べたものは分ける
                    whole = normalize(piece)
                    blocks.append((len(text), len(whole), s["n"], i, _context(heads, _GRADE), _context(heads, _FIELD), course))
                    text += whole
    starts = [b[0] for b in blocks]
    out = []
    for item, name in zip(items, names):
        full, found = bare(item["t"]), []
        key = full[:24]
        grades = set(_GRADE.findall(unicodedata.normalize("NFKC", "".join(f"第{g}学年" for g in item.get("g", "").split("・") if g))))
        fields = _context(item.get("p", "").split(" / "), _FIELD)
        pos = text.find(key) if len(key) >= 9 else -1
        while pos >= 0:
            start, length, n, i, g, f, course = blocks[bisect_right(starts, pos) - 1]
            near = SequenceMatcher(None, full[:400], text[pos:pos + len(full[:400])], autojunk=False).ratio()
            quoted = text[pos:start + length]   # 前半の文だけを枠で引いていることもある
            if near < NEAR and 40 <= len(quoted) < len(full) and SequenceMatcher(None, full[:len(quoted)], quoted, autojunk=False).ratio() >= 0.95:
                near = NEAR
            fits = _NUMBER.fullmatch(text[start:pos]) and near >= NEAR
            if len(full) < 24:   # 短いものは見出しなので、相手もそこで終わっていること。「第1学年の目標と内容」はよい
                fits = fits and re.fullmatch(r"(?:の(?:目標|内容).{0,6})?", text[pos + len(full):start + length])
            if fits and not (g and grades and not g & grades) and not (f and fields and not f & fields) and not (course and name and name not in course):
                found.append((pos, near, n, i, bool(g & grades or f & fields or name in course)))
            pos = text.find(key, pos + 1)
        out.append(found)
    return out


def _route(found: list[list[tuple[int, float, int, int, bool]]]) -> list[tuple[int, float, int, int, bool] | None]:
    """項目と解説はほぼ同じ順に並ぶ。前から順にたどり、行き来がいちばん少ない組み合わせを選ぶ。"""
    best: list[tuple[float, int, tuple]] = [(0.0, 0, ())]   # (重さ, 最後の位置, 選んだもの)
    for cands in found:
        step = [(cost + (SKIP if cands else 0), at, (picked, None)) for cost, at, picked in best]
        for c in cands:
            move = lambda at: min((c[0] - at) / 20000, 2.0) if c[0] >= at else 1.0 + min((at - c[0]) / 20000, 2.0)
            step.append(min(((cost + move(at) + (1 - c[1]) * 5, c[0], (picked, c)) for cost, at, picked in best), key=lambda x: x[0]))
        kept: dict[int, tuple[float, int, tuple]] = {}
        for x in sorted(step, key=lambda x: x[0]):
            kept.setdefault(x[1], x)
        best = list(kept.values())[:60]
    out, chain = [], best[0][2]
    while chain:
        out.append(chain[1])
        chain = chain[0]
    return out[::-1]


def link(book: dict, secs: list[dict], subjects: dict[str, list[dict]]) -> dict[str, tuple[int, int]]:
    """{学習指導要領コード: (節の番号, 節の中の何番目か)}。解説が枠や見出しで引いた文と、項目の文を照合して結ぶ。

    LODが示す解説のページは、差し替え前のPDFや付録を指すものがあり、位置がずれる。そのため文そのもので照合する。
    """
    parts, out = book.get("parts", []), {}
    for si, slug in enumerate(book["subjects"]):
        mine = [s for s in secs if not parts or len(parts) != len(book["subjects"]) or s["h"][:1] == [parts[si]]]
        items = subjects.get(slug, [])
        found = _candidates(items, mine)
        picked = _route(found)
        texts = [bare(item["t"]) for item in items]
        same, alike = Counter(texts), Counter(t[:24] for t in texts)
        # 書き出しが同じ項目がほかにもあるものは、文がほぼ同じでなければ、その項目を引いたとは言えない
        picked = [c if c and (alike[t[:24]] == 1 or c[1] >= 0.95 or c[1] == NEAR) else None for t, c in zip(texts, picked)]
        sure = [c[0] if c and same[t] == 1 else None for t, c in zip(texts, picked)]
        for x, (item, c) in enumerate(zip(items, picked)):
            if not c:
                continue
            if sure[x] is None:   # 「次のような知識を身に付けること」のような決まり文句。場所を確かめられるときだけ結ぶ
                before = next((p for p in reversed(sure[:x]) if p is not None), None)
                after = next((p for p in sure[x + 1:] if p is not None), None)
                far = len(found[x]) > 1 and before is not None and c[0] > before + 6000
                between = before is not None and before <= c[0] and not far and not (after is not None and before <= after < c[0])
                first = before is None and after is not None and c[0] <= after <= c[0] + 2000
                if not between and not first and not (len(found[x]) == 1 and c[4]):   # 同じ学年・分野・科目の中に1か所しかなければよい
                    continue
            out[item["c"]] = (c[2], c[3])
    return out


# --- 取り込み
def books() -> list[dict]:
    return json.loads((MANIFEST / "commentary.json").read_text("utf-8"))["books"]


def load(book_id: str) -> dict:
    return json.loads((DATA / f"{book_id}.json").read_text("utf-8"))


def download(book: dict) -> Path:
    if not book["url"].startswith((BASE + "content/", BASE + "component/a_menu/education/")):
        raise ValueError(f"許可していない取得先: {book['url']}")
    p = CACHE / "commentary" / f"{book['id']}.pdf"
    if not p.exists():
        p.parent.mkdir(parents=True, exist_ok=True)
        req = urllib.request.Request(book["url"], headers={"User-Agent": "curriculum-archive"})
        with urllib.request.urlopen(req, timeout=60) as r:
            p.write_bytes(r.read())
        time.sleep(0.5)
    if hashlib.sha256(p.read_bytes()).hexdigest() != book["sha256"]:
        raise ValueError(f"PDFが台帳と違います（差し替えの可能性。中身を確かめてから台帳を直す）: {book['id']}")
    return p


def import_one(book: dict) -> tuple[str, int, int]:
    secs = sections(convert(download(book), book["first"], book["last"], book.get("formula", False), book.get("large", False)), book.get("parts", []))
    DATA.mkdir(parents=True, exist_ok=True)
    body = ",\n".join(json.dumps(s, ensure_ascii=False, separators=(",", ":")) for s in secs)   # 差分を読めるよう、1節1行にする
    (DATA / f"{book['id']}.json").write_text(f'{{"id":"{book["id"]}","sections":[\n{body}\n]}}\n', "utf-8", newline="\n")
    return book["id"], len(secs), sum(len(b[3]) for s in secs for b in s["b"])


def import_all(only: list[str] | None = None) -> list[tuple[str, int, int]]:
    todo = [b for b in books() if not only or b["id"] in only]
    for b in todo:
        download(b)
    with ProcessPoolExecutor(max(2, (os.cpu_count() or 4) // 2)) as pool:
        return list(pool.map(import_one, todo))
