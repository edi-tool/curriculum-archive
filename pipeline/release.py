"""公開用データの生成。web/public/data に書くのはこのモジュールだけ。"""
import json
import re
import shutil
from collections import defaultdict
from itertools import combinations

from . import MANIFEST, OUT
from . import align as al
from . import catalog, commentary, fetch, historical, lod
from .rights import Gate

COS_TEXT = ("LOD-COS-ITEMS", "LOD-COS-HIERARCHY")
ALIASES = {  # 改称による対応。相手の版にある名前だけを使う
    "道徳": ["特別の教科道徳"], "総合的な学習の時間": ["総合的な探究の時間"], "養護・訓練": ["自立活動"],
    "ねらい及び内容等": ["ねらい及び内容"], "ねらい及び内容": ["ねらい及び内容等"],
    "各教科(共通)": ["各教科"], "各教科": ["各教科(共通)"],
    "内容": ["ねらい及び内容", "ねらい及び内容等"],   # 1964年の幼稚園教育要領
    "指導および指導計画作成上の留意事項": ["指導計画作成上の留意事項", "指導計画の作成に当たっての留意事項", "指導計画及び教育課程に係る教育時間の終了後等に行う教育活動などの留意事項"],
    "指導計画作成上の留意事項": ["指導計画の作成に当たっての留意事項", "指導計画及び教育課程に係る教育時間の終了後等に行う教育活動などの留意事項"],
}


def write(rel: str, obj) -> None:
    p = OUT / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), "utf-8")


def edition_items(items: dict, edition_uri: str) -> list[dict]:
    """版に含まれる細目を、その版のコード表の掲載順に並べる。"""
    mine = [i for i in items.values() if edition_uri in i["revisions"]]
    tables: dict[str, int] = defaultdict(int)
    for i in mine:
        for t in i["order"]:
            tables[t] += 1
    if not tables:
        return []
    best = max(tables, key=lambda t: (tables[t], t))
    missing = [i["code"] for i in mine if best not in i["order"]]
    if missing:
        raise ValueError(f"{edition_uri}: コード表 {best} に掲載順がない細目が {len(missing)} 件")
    return sorted(mine, key=lambda i: i["order"][best])


def depth(items: dict, code: str) -> int:
    d, p = 0, items[code]["parent"]
    while p and d < 15:
        d, p = d + 1, items[p]["parent"]
    return d


def grade_label(gs: list[str]) -> str:
    return "・".join(gs) if gs and all(g.isdigit() for g in gs) else ""


def section(items: dict, i: dict, unit_count: dict) -> dict:
    s = {"c": i["code"], "t": i["text"], "d": depth(items, i["code"])}
    for key, val in (("n", i["number"]), ("p", i["path"]), ("s", i["subject"]), ("g", grade_label(i["grades"])),
                     ("k", i["commentary"]), ("r", i["cites"]), ("u", unit_count.get(i["code"], 0)), ("note", i["note"])):
        if val:
            s[key] = val
    return s


def compare_key(area: dict, target_names: set) -> tuple[str, str]:
    dept, name = area["dept"], area["name"]
    if (dept, name) not in target_names:
        name = next((n for n in ALIASES.get(name, ()) if (dept, n) in target_names), name)
    return dept, name


def version_pairs(eds: list[dict]) -> list[tuple[dict, dict]]:
    """比べる組。どの2つの年も選べるように、本文のある版を総当たりで組にする（古い版が先）。"""
    return list(combinations(eds, 2))


def build() -> dict:
    gate = Gate.load()
    text_decisions = gate.require_text(*COS_TEXT)   # 未承認ならここで止まる
    book_decisions = gate.require_text("LOD-TB-UNITS", "LOD-TB-BOOKS")
    gate.require_text("LOD-COS-COMMENTARY", "LOD-COS-CITATIONS", "LOD-COS-SUBJECT", "LOD-COS-SUBJECTAREA", "LOD-COS-REVISION")
    paths = fetch.fetch_all()
    if OUT.exists():
        shutil.rmtree(OUT)

    editions = lod.load_editions(paths["LOD-COS-REVISION"])
    old = {h["id"]: h for h in historical.editions()}
    editions = lod.sort_editions(editions + [lod.new_edition(h) for h in old.values() if "new" in h])
    for e in editions:
        e["date"] = historical.date_fixes().get(e["id"], e["date"])
        e["major"] = bool(re.fullmatch(r".+-(\d{4})-\1", e["id"]))
        e["coded"], e["abridged"], e["source"] = e["id"] not in old, False, None
    items = lod.load_items(paths)
    areas = lod.load_areas(paths["LOD-COS-SUBJECTAREA"])
    tb = lod.load_textbook_units(paths, set(items))
    unit_count: dict[str, int] = defaultdict(int)
    for u in tb["units"]:
        for c in u["codes"]:
            unit_count[c] += 1

    # 版ごとの本文
    per_edition: dict[str, dict[str, list[dict]]] = {}
    decisions: dict[str, list[str]] = {}
    for e in editions:
        decisions[e["id"]] = text_decisions
        if e["id"] in old:
            decisions[e["id"]] = gate.require_text(old[e["id"]]["asset"])   # 旧版も資料ごとに承認を確かめる
            h = historical.load(e["id"])
            if "erid" in old[e["id"]]:
                e |= {"erid_asset": old[e["id"]]["asset"], "erid_format": old[e["id"]]["erid"]}
            e |= {"has_text": True, "sections": sum(len(s["sections"]) for s in h["subjects"]), "abridged": h["abridged"], "source": h["source"],
                  "urls": [h["source"]], "subjects": [{"slug": s["slug"], "name": s["name"], "count": len(s["sections"])} for s in h["subjects"]]}
            per_edition[e["id"]] = {}
            for s in h["subjects"]:
                uri = f"hist:{e['id']}:{s['slug']}"
                areas[uri] = {"name": s["name"], "label": s["name"], "dept": "hist"}
                per_edition[e["id"]][uri] = s["sections"]
                write(f"text/{e['id']}/{s['slug']}.json", {"rights": decisions[e["id"]], "edition": e["id"], "subject": s["name"], "sections": s["sections"]})
            continue
        rows = edition_items(items, e["uri"])
        e["has_text"], e["sections"], e["subjects"] = bool(rows), len(rows), []
        if not rows:
            continue
        by_area: dict[str, list[dict]] = defaultdict(list)
        for i in rows:
            by_area[i["area"]].append(section(items, i, unit_count))
        per_edition[e["id"]] = by_area
        for uri, secs in by_area.items():   # 掲載順
            slug = lod.slug_of(secs[0]["c"])
            e["subjects"].append({"slug": slug, "name": areas[uri]["label"], "count": len(secs)})
            write(f"text/{e['id']}/{slug}.json", {"rights": text_decisions, "edition": e["id"], "subject": areas[uri]["label"], "sections": secs})
        if len({s["slug"] for s in e["subjects"]}) != len(e["subjects"]):
            raise ValueError(f"教科のslugが重複: {e['id']}")

    kc = write_commentary(gate, per_edition)
    for e in editions:   # 解説へのリンクを付けて書き直す
        for uri, secs in per_edition.get(e["id"], {}).items():
            links = [s for s in secs if (e["id"], s["c"]) in kc]
            for s in links:
                s["kc"] = kc[e["id"], s["c"]]
            if links:
                write(f"text/{e['id']}/{lod.slug_of(secs[0]['c'])}.json", {"rights": text_decisions, "edition": e["id"], "subject": areas[uri]["label"], "sections": secs})

    # 検索索引。同じ細目が複数の版にあるときは1行にまとめ、版の一覧を持たせる
    by_course: dict[str, list[dict]] = defaultdict(list)
    for e in editions:
        if e["has_text"]:
            by_course[e["course"]].append(e)
    search_files = []
    for course, eds in by_course.items():
        head = {"course": course, "school": eds[0]["school"], "short": eds[0]["school_short"], "group": eds[0]["group"]}
        if not eds[0]["coded"]:
            search_files.append(head | {"count": historical_search(course, eds, per_edition, decisions)})
            continue
        uris = [e["uri"] for e in eds]
        labels: dict[str, int] = {}
        rows = []
        for i in items.values():
            revs = [uris.index(r) for r in i["revisions"] if r in uris]
            if not revs:
                continue
            si = labels.setdefault(i["area"], len(labels))
            rows.append([i["code"], si, revs, grade_label(i["grades"]), i["path"], i["text"]])
        write(f"search/{course}.json", {
            "rights": text_decisions, "editions": [e["id"] for e in eds],
            "subjects": [[lod.slug_of(next(r[0] for r in rows if r[1] == n)), areas[u]["label"], areas[u]["name"]] for u, n in labels.items()],
            "rows": rows})
        search_files.append(head | {"count": len(rows)})

    # 新旧比較
    pairs = []
    by_school: dict[str, list[dict]] = defaultdict(list)
    for e in editions:
        if e["has_text"]:
            by_school[e["school"]].append(e)
    for school, eds in by_school.items():
        for a, b in version_pairs(eds):
            pairs.append(compare(a, b, per_edition, areas, sorted({*decisions[a["id"]], *decisions[b["id"]]})))

    # 教科書単元（教科ごとに分割し、開いたときだけ読む）
    by_file: dict[str, list] = defaultdict(list)
    for u in tb["units"]:
        for key in {(items[c]["area"], lod.slug_of(c)) for c in u["codes"]}:
            by_file[key].append(u)
    for (area, slug), units in by_file.items():
        bidx: dict[str, int] = {}
        out_units, codes = [], defaultdict(list)
        for n, u in enumerate(units):
            out_units.append([u["name"], u["id"], [[bidx.setdefault(b, len(bidx)), pg] for b, pg in u["where"]]])
            for c in u["codes"]:
                if items[c]["area"] == area:
                    codes[c].append(n)
        write(f"textbooks/{slug}.json", {
            "rights": book_decisions, "books": [[*tb["books"].get(b, [lod.unquote(b.rsplit('/', 1)[-1]), "", ""]), b] for b in bidx],
            "units": out_units, "codes": codes})

    docs = catalog.build(editions)
    write("catalog.json", docs)
    write("editions.json", editions)
    known = catalog.known_publications()
    write("coverage.json", catalog.coverage(docs, editions, known["items"], {k: known["source"][k] for k in ("title", "url")}))
    write("compare/index.json", pairs)
    write("rights-decisions.json", json.loads((MANIFEST / "rights-decisions.json").read_text("utf-8")))
    stats = {
        "documents": len(docs), "seed_documents": sum(d["origin"] == "seed" for d in docs),
        "editions": len(editions), "editions_with_text": sum(e["has_text"] for e in editions),
        "sections": sum(f["count"] for f in search_files), "coded_sections": len(items), "commentary_links": sum(len(i["commentary"]) for i in items.values()),
        "commentary_books": len(commentary.books()), "commentary_items": len(kc),
        "textbook_units": len(tb["units"]), "textbook_links": sum(unit_count.values()),
        "documents_pending_review": sum(d["publication"] == "pending_review" for d in docs),
    }
    write("translations.json", translations(per_edition))
    write("next.json", json.loads((MANIFEST / "next-revision.json").read_text("utf-8")))
    write("meta.json", {"stats": stats, "known_source": known["source"], "groups": [dict(zip(("id", "label", "from", "to", "note"), g)) for g in catalog.GROUPS],
                        "schools": catalog.SCHOOLS, "categories": catalog.CATEGORIES, "search": search_files,
                        "sources": fetch.sources(), "code_tables": catalog.code_tables(items), "notes": catalog.revision_notes()})
    return stats


def translations(per_edition: dict) -> list[dict]:
    """文部科学省が公開している英訳（仮訳）へのリンク。英文そのものは出力しない。"""
    items = json.loads((MANIFEST / "translations.json").read_text("utf-8"))["items"]
    for t in items:
        slugs = {lod.slug_of(v[0]["c"]) for v in per_edition[t["edition"]].values()}
        if t["subject"] is not None and t["subject"] not in slugs:
            raise ValueError(f"英訳の対応先がありません: {t['edition']} {t['title']}")
        if not t["url"].startswith("https://www.mext.go.jp/"):
            raise ValueError(f"文部科学省以外の英訳: {t['url']}")
    return items


def write_commentary(gate: Gate, per_edition: dict) -> dict[tuple[str, str], str]:
    """解説の本文を冊ごとに書き、{(版, コード): "冊/節#b番号"} を返す。"""
    index, out = [], {}
    for book in commentary.books():
        rights = gate.require_text(book["asset"])   # 冊ごとに承認を確かめる
        secs = commentary.load(book["id"])["sections"]
        subjects = {lod.slug_of(v[0]["c"]): v for v in per_edition[book["edition"]].values()}
        if missing := set(book["subjects"]) - set(subjects):
            raise ValueError(f"{book['id']}: 版にない教科 {missing}")
        links = commentary.link(book, secs, subjects)
        back: dict[tuple[int, int], str] = {}
        for slug in book["subjects"]:
            for item in subjects[slug]:
                if item["c"] in links:
                    out[book["edition"], item["c"]] = "{}/{}#b{}".format(book["id"], *links[item["c"]])
                    back.setdefault(links[item["c"]], f"{slug}#{item['c']}")
        write(f"commentary/{book['id']}.json", {"rights": rights, "id": book["id"], "sections": [
            s | {"b": [[*b, back[s["n"], i]] if (s["n"], i) in back else b for i, b in enumerate(s["b"])]} for s in secs]})
        index.append({k: book.get(k) for k in ("id", "school", "name", "edition", "subjects", "url", "parts", "formula", "retrieved_on")} | {
            "chars": sum(len(b[3]) for s in secs for b in s["b"]), "linked": len(links), "sections": [{"n": s["n"], "h": s["h"], "p": s["p"]} for s in secs]})
    write("commentary/index.json", index)
    return out


def compare(a: dict, b: dict, per_edition: dict, areas: dict, rights: list[str]) -> dict:
    left_areas, right_areas = per_edition[a["id"]], per_edition[b["id"]]
    mixed = a["coded"] != b["coded"]
    if mixed:   # 旧版には部・障害種の区分がないので、学校種全体の区分（NCを含む）どうしだけを名前で対応づける
        whole = lambda u: areas[u]["dept"] == "hist" or areas[u]["dept"] in lod.MAIN_SCHOOL or areas[u]["dept"].endswith("-NC")
        left_areas, right_areas = ({u: s for u, s in x.items() if whole(u)} for x in (left_areas, right_areas))
        areas = {u: areas[u] | {"dept": ""} for u in [*left_areas, *right_areas]}
    right_names = {(areas[u]["dept"], areas[u]["name"]): u for u in right_areas}
    left_names = {compare_key(areas[u], set(right_names)): u for u in left_areas}
    pid = f"{a['id']}__{b['id']}"
    subjects = []
    for key in [*right_names, *(k for k in left_names if k not in right_names)]:
        lu, ru = left_names.get(key), right_names.get(key)
        if mixed and a["school_short"] == "特支" and not (lu and ru):
            continue
        left, right = left_areas.get(lu, []), right_areas.get(ru, [])
        slug = lod.slug_of((right or left)[0]["c"])
        rows = al.align(left, right)
        n = {k: sum(r[2] == k for r in rows) for k in ("same", "similar", "added", "removed")}
        subjects.append({"slug": slug, "name": areas[ru or lu]["label"], "old_name": areas[lu]["label"] if lu else None,
                         "left": lod.slug_of(left[0]["c"]) if left else None, "right": lod.slug_of(right[0]["c"]) if right else None, "n": n})
        write(f"compare/{pid}/{slug}.json", {"rights": rights, "rows": rows})
    return {"id": pid, "from": a["id"], "to": b["id"], "school": a["school"], "subjects": subjects}


def historical_search(course: str, eds: list[dict], per_edition: dict, decisions: dict) -> int:
    """旧版の検索索引。識別子が同じ（同じ位置・同じ文）項目は1行にまとめる。"""
    slugs: dict[str, int] = {}
    names, rows = [], {}
    for n, e in enumerate(eds):
        for uri, secs in per_edition[e["id"]].items():
            slug = uri.rsplit(":", 1)[1]
            if slug not in slugs:
                slugs[slug] = len(slugs)
                name = next(s["name"] for s in e["subjects"] if s["slug"] == slug)
                names.append([slug, name, name])
            for s in secs:
                rows.setdefault(s["c"], [s["c"], slugs[slug], [], s.get("g", ""), " / ".join(historical.short(p) for p in s["p"].split(" / ")), s["t"]])[2].append(n)
    write(f"search/{course}.json", {"rights": sorted({d for e in eds for d in decisions[e["id"]]}), "editions": [e["id"] for e in eds],
                                    "subjects": names, "rows": list(rows.values())})
    return len(rows)
