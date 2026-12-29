"""収集台帳(CSV)を公開用の資料目録に変換する。本文は一切扱わない。"""
import csv
import json
import re

from . import MANIFEST, commentary

GROUPS = [  # id, 表示名, 開始年, 終了年(含む), 説明
    ("1947", "1947–57年 試案期", 1947, 1957, "手引きとして示された試案と、その改訂版の時期。"),
    ("1958", "1958–67年 告示化", 1958, 1967, "文部省告示として公示されるようになった時期。"),
    ("1968", "1968–76年 昭和43年改訂", 1968, 1976, "昭和43〜47年に順次改訂された版。"),
    ("1977", "1977–88年 昭和52年改訂", 1977, 1988, "昭和52〜54年に順次改訂された版。"),
    ("1989", "1989–97年 平成元年改訂", 1989, 1997, "平成元年に改訂された版。"),
    ("1998", "1998–2006年 平成10年改訂", 1998, 2006, "平成10・11年改訂と、平成15年などの一部改正。"),
    ("2008", "2007–15年 平成20年改訂", 2007, 2015, "平成20・21年改訂と、平成22・27年の一部改正。"),
    ("2017", "2016–25年 平成29年改訂", 2016, 2025, "平成29・30・31年改訂。現行の学習指導要領。"),
    ("2026", "2026年– 次期改訂", 2026, 9999, "中央教育審議会の答申と、これから公表される告示。"),
]
SCHOOLS = ["幼", "小", "中", "高", "特支"]
CATEGORY = {
    "guideline": "指導要領", "guideline_draft": "指導要領", "historical_catalog_item": "指導要領",
    "commentary": "解説・指導書", "historical_commentary": "解説・指導書",
    "council_report": "答申", "appendix": "答申", "summary": "答申", "draft": "答申",
    "notice": "通知・改正", "comparison": "通知・改正",
    "index": "索引・調査資料", "research_reference": "索引・調査資料", "restricted_index": "索引・調査資料",
}
CATEGORIES = ["指導要領", "解説・指導書", "答申", "通知・改正"]
_SNES = re.compile(r"盲|聾|ろう|養護|養幼|養小|養高|特別支援")
_AG = re.compile(r"AG\d{8}")


def group_of(year: int) -> str:
    return next(g[0] for g in GROUPS if g[2] <= year <= g[3])


def schools_of(raw: str, title: str) -> list[str]:
    if _SNES.search(title) and raw not in ("全校種", "複数", "小中特支"):
        return ["特支"]
    if raw in ("全校種", "複数", "全対象校種"):
        return list(SCHOOLS)
    if raw == "旧特支":
        return ["特支"]
    if raw in SCHOOLS:
        return [raw]
    return [s for s in SCHOOLS if s in raw]


def last_year(raw: str) -> int | None:
    ys = [int(y) for y in re.findall(r"\d{4}", raw)]
    return max(ys) if ys else None


def load_seed() -> list[dict]:
    with open(MANIFEST / "source-seed.csv", encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))
    fixes = json.loads((MANIFEST / "corrections.json").read_text("utf-8"))
    by_id = {r["record_id"]: r for r in rows}
    for c in fixes:  # 元のCSVは書き換えず、根拠つきの補正だけを重ねる
        by_id[c["record_id"]][c["field"]] = c["value"]
    return rows


def build(editions: list[dict]) -> list[dict]:
    """資料目録を返す。版の情報はLODの既存の対応から引き継ぐ。"""
    by_ag = {a: e for e in editions for a in e["erid_ids"]}
    by_url = {e["source"]: e for e in editions if e.get("source")}
    by_record = {e["erid_asset"]: e for e in editions if e.get("erid_asset")}
    docs, matched = [], set()
    for r in load_seed():
        if r["type"] == "dataset_or_service":
            continue   # 資料ではない。使っているデータは lod-sources.json に記録している
        ag = _AG.search(r["missing"])
        imported = by_record.get(r["record_id"])
        ed = imported or (by_ag.get(ag.group()) if ag else by_url.get(r["source_url"]))
        if ed:
            matched.add(ed["id"])
        year = int(ed["date"][:4]) if ed else last_year(r["year"])
        docs.append({
            "id": r["record_id"], "title": r["title"].strip(), "year": year, "year_note": r["year"],
            "date": ed["date"] if ed else None,
            "group": None if r.get("group") == "cross" else group_of(year),
            "schools": schools_of(r["school"], r["title"]),
            "category": CATEGORY[r["type"]], "type": r["type"], "format": r["format"],
            "url": r["source_url"], "found_at": r["discovery_url"] or None,
            "access": r["access_status"], "publication": r["publication"],
            "rights_basis": r["rights_basis"], "terms_url": r["terms_url"], "missing": r["missing"],
            "checked_on": r["checked_on"], "erid_id": ag.group() if ag else None,
            "edition": ed["id"] if ed else None,
            "gazette": ed["gazette"] if ed else None, "ndl": ed["ndl"] if ed else None,
            "origin": "seed",
        })
        if imported:
            docs[-1] |= {
                "url": imported["source"], "access": "manual_archive",
                "publication": "text_published", "checked_on": "2026-12-29",
                "rights_basis": "告示本文（著作権法第13条第2号）",
                "missing": "国立教育政策研究所の旧データベースを国立国会図書館WARPで保存した版。",
            }
    for ed in editions:  # 台帳に無い版(一部改正など)はLODの書誌から補う
        if ed["id"] in matched:
            continue
        mext = not ed["uri"]
        docs.append({
            "id": ("MEXT-" if mext else "COS-") + ed["id"], "title": ed["name"], "year": int(ed["date"][:4]), "year_note": ed["date"][:4],
            "date": ed["date"], "group": group_of(int(ed["date"][:4])), "schools": [ed["school_short"]],
            "category": "指導要領", "type": "guideline", "format": "HTML",
            "url": ed["urls"][0] if ed["urls"] else ed["uri"], "found_at": ed["uri"] or "https://www.mext.go.jp/a_menu/shotou/old-cs/index.htm",
            "access": "source_opened_web" if mext else "lod_metadata", "publication": "link_only",
            "rights_basis": "告示（著作権法第13条）。掲載ページは文部科学省ウェブサイト利用規約" if mext else "学習指導要領LODの書誌情報（CC BY 4.0）",
            "terms_url": "https://www.mext.go.jp/b_menu/1351168.htm" if mext else "https://creativecommons.org/licenses/by/4.0/",
            "missing": "", "checked_on": "2026-12-28", "erid_id": None, "edition": ed["id"],
            "gazette": ed["gazette"], "ndl": ed["ndl"], "origin": "mext" if mext else "lod",
        })
    for a in additional():
        docs.append({k: a[k] for k in ("id", "title", "year", "year_note", "date", "group", "schools", "category", "type", "format", "url", "found_at", "access", "rights_basis", "terms_url", "ndl")}
                    | {"publication": "link_only", "missing": a["note"], "checked_on": "2026-12-28", "erid_id": None, "edition": None, "gazette": None, "origin": "added"})
    docs.sort(key=lambda d: (d["year"] or 0, d["date"] or "", d["id"]))
    return docs


def additional() -> list[dict]:
    """収集台帳のあとに、原本か書誌を開いて確かめた資料。改訂の区分(group)は、発行年でなく対応する改訂で決める。"""
    return json.loads((MANIFEST / "additional-sources.json").read_text("utf-8"))


def known_publications() -> dict:
    """発行・公表された事実は分かるが、閲覧できる場所をまだ調べていない資料と、改訂がなかったと確かめた時期。"""
    return json.loads((MANIFEST / "known-publications.json").read_text("utf-8"))


def revision_notes() -> list[dict]:
    """改訂の時期ごとの要点。文部科学省のページで確かめ、このサイトの言葉で書いたもの。"""
    d = json.loads((MANIFEST / "revision-notes.json").read_text("utf-8"))
    return [{"group": n["group"], "text": n["text"], "source": d["sources"][n["source"]]} for n in d["notes"]]


def code_tables(items: dict[str, dict]) -> dict:
    """公式コード表の最新の版と、本文データの元になった版。"""
    d = json.loads((MANIFEST / "code-tables.json").read_text("utf-8"))
    used: dict[str, str] = {}
    for i in items.values():
        for v in i["order"]:
            used[v[:2]] = max(used.get(v[:2], ""), v)
    return {"url": d["url"], "checked_on": d["checked_on"], "tables": [t | {"used": used[t["version"][:2]]} for t in d["tables"]]}


def coverage(docs: list[dict], editions: list[dict], known: list[dict] = (), source: dict | None = None) -> list[dict]:
    """年代×学校種×資料種の所在。0件は「欠落」ではなく「未調査」とする。"""
    with_text = {(e["group"], e["school_short"], "指導要領") for e in editions if e["has_text"]}
    with_text |= {("2017", b["school"][0], "解説・指導書") for b in commentary.books()}
    issued = {(k["group"], s, k["category"]): k for k in known for s in k["schools"]}
    cells = []
    for g in GROUPS:
        for s in SCHOOLS:
            for c in CATEGORIES:
                hits = [d for d in docs if d["group"] == g[0] and s in d["schools"] and d["category"] == c]
                if (g[0], s, c) in with_text:
                    state = "text"
                elif hits:
                    state = "located"
                elif g[0] == "2026" and c != "答申":
                    state = "not_yet_published"
                elif (g[0], s, c) in issued:
                    state = "issued"
                else:
                    state = "unsurveyed"
                k = issued.get((g[0], s, c)) if state == "issued" else None
                if k:
                    state = k.get("state", "issued")
                cells.append({"group": g[0], "school": s, "category": c, "count": len(hits), "state": state} | ({"note": k["note"], "source": k.get("source", source)} if k else {}))
    return cells
