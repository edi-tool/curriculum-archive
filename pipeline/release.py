"""公開用データの生成。web/public/data に書くのはこのモジュールだけ。"""
import json
import shutil
from collections import defaultdict

from . import MANIFEST, OUT
from . import align as al
from . import catalog, fetch, lod
from .rights import Gate

COS_TEXT = ("LOD-COS-ITEMS", "LOD-COS-HIERARCHY")
ALIASES = {  # 改称による対応
    "道徳": "特別の教科道徳", "総合的な学習の時間": "総合的な探究の時間",
    "ねらい及び内容等": "ねらい及び内容", "各教科(共通)": "各教科", "各教科": "各教科(共通)",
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
    name = area["name"]
    if (area["dept"], name) not in target_names and (area["dept"], ALIASES.get(name)) in target_names:
        name = ALIASES[name]
    return area["dept"], name


def build() -> dict:
    gate = Gate.load()
    text_decisions = gate.require_text(*COS_TEXT)   # 未承認ならここで止まる
    book_decisions = gate.require_text("LOD-TB-UNITS", "LOD-TB-BOOKS")
    gate.require_text("LOD-COS-COMMENTARY", "LOD-COS-CITATIONS", "LOD-COS-SUBJECT", "LOD-COS-SUBJECTAREA", "LOD-COS-REVISION")
    paths = fetch.fetch_all()
    if OUT.exists():
        shutil.rmtree(OUT)

    editions = lod.load_editions(paths["LOD-COS-REVISION"])
    items = lod.load_items(paths)
    areas = lod.load_areas(paths["LOD-COS-SUBJECTAREA"])
    tb = lod.load_textbook_units(paths, set(items))
    unit_count: dict[str, int] = defaultdict(int)
    for u in tb["units"]:
        for c in u["codes"]:
            unit_count[c] += 1

    # 版ごとの本文
    per_edition: dict[str, dict[str, list[dict]]] = {}
    for e in editions:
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

    # 検索索引。同じ細目が複数の版にあるときは1行にまとめ、版の一覧を持たせる
    by_course: dict[str, list[dict]] = defaultdict(list)
    for e in editions:
        if e["has_text"]:
            by_course[e["course"]].append(e)
    search_files = []
    for course, eds in by_course.items():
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
        search_files.append({"course": course, "school": eds[0]["school"], "short": eds[0]["school_short"], "group": eds[0]["group"], "count": len(rows)})

    # 新旧比較。同じ学校種で隣り合う版と、一部改正を挟まない改訂どうし
    pairs = []
    by_school: dict[str, list[dict]] = defaultdict(list)
    for e in editions:
        if e["has_text"]:
            by_school[e["school"]].append(e)
    for school, eds in by_school.items():
        todo = list(zip(eds, eds[1:]))
        if len(eds) > 2:
            todo.append((eds[0], eds[-1]))
        for a, b in todo:
            pairs.append(compare(a, b, per_edition, areas, text_decisions))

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

    docs, services = catalog.build(editions)
    write("catalog.json", docs)
    write("editions.json", editions)
    write("coverage.json", catalog.coverage(docs, editions))
    write("compare/index.json", pairs)
    write("rights-decisions.json", json.loads((MANIFEST / "rights-decisions.json").read_text("utf-8")))
    stats = {
        "documents": len(docs), "seed_documents": sum(d["origin"] == "seed" for d in docs),
        "editions": len(editions), "editions_with_text": sum(e["has_text"] for e in editions),
        "sections": len(items), "commentary_links": sum(len(i["commentary"]) for i in items.values()),
        "textbook_units": len(tb["units"]), "textbook_links": sum(unit_count.values()),
        "documents_pending_review": sum(d["publication"] == "pending_review" for d in docs),
    }
    write("meta.json", {"stats": stats, "groups": [dict(zip(("id", "label", "from", "to", "note"), g)) for g in catalog.GROUPS],
                        "schools": catalog.SCHOOLS, "categories": catalog.CATEGORIES, "search": search_files,
                        "sources": fetch.sources(), "services": services})
    return stats


def compare(a: dict, b: dict, per_edition: dict, areas: dict, rights: list[str]) -> dict:
    left_areas, right_areas = per_edition[a["id"]], per_edition[b["id"]]
    right_names = {(areas[u]["dept"], areas[u]["name"]): u for u in right_areas}
    left_names = {compare_key(areas[u], set(right_names)): u for u in left_areas}
    pid = f"{a['id']}__{b['id']}"
    subjects = []
    for key in [*right_names, *(k for k in left_names if k not in right_names)]:
        lu, ru = left_names.get(key), right_names.get(key)
        left, right = left_areas.get(lu, []), right_areas.get(ru, [])
        slug = lod.slug_of((right or left)[0]["c"])
        rows = al.align(left, right)
        n = {k: sum(r[2] == k for r in rows) for k in ("same", "similar", "added", "removed")}
        subjects.append({"slug": slug, "name": areas[ru or lu]["label"], "old_name": areas[lu]["label"] if lu else None,
                         "left": lod.slug_of(left[0]["c"]) if left else None, "right": lod.slug_of(right[0]["c"]) if right else None, "n": n})
        write(f"compare/{pid}/{slug}.json", {"rights": rights, "rows": rows})
    return {"id": pid, "from": a["id"], "to": b["id"], "school": a["school"], "subjects": subjects}
