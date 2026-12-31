"""学習指導要領LODと教科書LODの読み込み。既存のコード・階層・対応関係をそのまま使う。"""
import gzip
from collections import defaultdict
from pathlib import Path
from urllib.parse import unquote

from pyoxigraph import BlankNode, RdfFormat, parse

from .catalog import group_of

COS = "https://w3id.org/jp-cos/"
TB = "https://w3id.org/jp-textbook/"
MAIN_SCHOOL = {  # 版の単位になる学校種 -> (slug, 表示名, 略称)
    "Kindergarten": ("kindergarten", "幼稚園", "幼"),
    "Elementary": ("elementary", "小学校", "小"),
    "LowerSecondary": ("lower-secondary", "中学校", "中"),
    "UpperSecondary": ("upper-secondary", "高等学校", "高"),
    "KindergartenDeptSNES": ("snes-kindergarten", "特別支援学校 幼稚部", "特支"),
    "ElementaryAndLowerSecondaryDeptSNES": ("snes-elementary-lower", "特別支援学校 小学部・中学部", "特支"),
    "UpperSecondaryDeptSNES": ("snes-upper", "特別支援学校 高等部", "特支"),
    "BlindElementaryDept": ("snes-blind-elementary", "盲学校 小学部", "特支"),
    "DeafElementaryDept": ("snes-deaf-elementary", "聾学校 小学部", "特支"),
    "BlindLowerSecondaryDept": ("snes-blind-lower", "盲学校 中学部", "特支"),
    "DeafLowerSecondaryDept": ("snes-deaf-lower", "聾学校 中学部", "特支"),
    "BlindUpperSecondaryDept": ("snes-blind-upper", "盲学校 高等部", "特支"),
    "DeafUpperSecondaryDept": ("snes-deaf-upper", "聾学校 高等部", "特支"),
    "BlindElementaryAndLowerSecondaryDept": ("snes-blind-elementary-lower", "盲学校 小学部・中学部", "特支"),
    "DeafElementaryAndLowerSecondaryDept": ("snes-deaf-elementary-lower", "聾学校 小学部・中学部", "特支"),
    "IntellectualElementaryAndLowerSecondaryDept": ("snes-intellectual-elementary-lower", "養護学校（精神薄弱教育） 小学部・中学部", "特支"),
    "PhysicalElementaryAndLowerSecondaryDept": ("snes-physical-elementary-lower", "養護学校（肢体不自由教育） 小学部・中学部", "特支"),
    "HealthElementaryAndLowerSecondaryDept": ("snes-health-elementary-lower", "養護学校（病弱教育） 小学部・中学部", "特支"),
    "IntellectualUpperSecondaryDept": ("snes-intellectual-upper", "養護学校（精神薄弱教育） 高等部", "特支"),
    "PhysicalUpperSecondaryDept": ("snes-physical-upper", "養護学校（肢体不自由教育） 高等部", "特支"),
    "HealthUpperSecondaryDept": ("snes-health-upper", "養護学校（病弱教育） 高等部", "特支"),
}
_SECTION_LABEL = [("Intellectual", "知的障害"), ("VHPH", "視・聴・肢・病"), ("Visual", "視覚障害"), ("Hearing", "聴覚障害"),
                  ("Physical", "肢体不自由"), ("Health", "病弱"), ("NC", "通則")]


def triples(path: Path):
    raw = gzip.decompress(path.read_bytes()) if path.suffix == ".gz" else path.read_bytes()
    for q in parse(raw, format=RdfFormat.TURTLE, base_iri="https://example.invalid/"):
        yield q.subject, q.predicate.value, q.object


def _local(iri: str) -> str:
    return iri.rsplit("/", 1)[-1].rsplit("#", 1)[-1]


def _key(node) -> str:
    return "_:" + node.value if isinstance(node, BlankNode) else node.value


def table(path: Path) -> dict[str, dict[str, list]]:
    out: dict = defaultdict(lambda: defaultdict(list))
    for s, p, o in triples(path):
        out[_key(s)][_local(p)].append(o)
    return out


def ja(values: list) -> str:
    for v in values:
        if getattr(v, "language", None) == "ja":
            return v.value
    return next((v.value for v in values if not getattr(v, "language", None)), values[0].value if values else "")


def subject_label(area_uri: str, name: str) -> str:
    """特別支援学校は同じ教科名が複数の部・障害種にあるため、区分を添える。"""
    dept = area_uri.removeprefix(COS).split("/")[0]
    if "SNES" not in dept or dept in MAIN_SCHOOL:
        return name
    part = "小学部・中学部" if dept.startswith("ElementaryAndLower") else "小学部" if dept.startswith("Elementary") \
        else "中学部" if dept.startswith("LowerSecondary") else "高等部" if dept.startswith("Upper") else "幼稚部"
    kind = next(label for k, label in _SECTION_LABEL if dept.endswith("-" + k))
    return f"{name}（{part}・{kind}）"


def slug_of(code: str) -> str:
    """教科等を表すコード先頭3桁。小文字はxを前置し、大文字小文字を区別しない環境でも衝突させない。

    コードのない旧版の識別子（kokugo-1a2b3c4d）は、最後のハイフンより前を使う。
    """
    if "-" in code:
        return code.rsplit("-", 1)[0]
    return "".join("x" + c if c.islower() else c.lower() for c in code[:3])


def load_editions(path: Path) -> list[dict]:
    out = []
    for uri, v in table(path).items():
        if "datePublished" not in v:
            continue
        course, base, rev = uri.removeprefix(COS).split("/")
        slug, school, short = MAIN_SCHOOL[course]
        date = v["datePublished"][0].value
        urls = [o.value for o in v["url"]]
        see = [o.value for o in v["seeAlso"]]
        out.append({
            "id": f"{slug}-{base}-{rev}", "uri": uri, "course": f"{slug}-{base}", "school": school, "school_short": short,
            "name": ja(v["name"]), "date": date, "start": v["startDate"][0].value if v["startDate"] else None,
            "group": group_of(int(date[:4])), "gazette": ja(v["citation"]) or None,
            "urls": [u.replace("http://www.mext.go.jp", "https://www.mext.go.jp") for u in urls if "erid.nier.go.jp" not in u],
            "erid_ids": [_local(u) for u in urls if "erid.nier.go.jp" in u],
            "ndl": next((u for u in see if "ndl.go.jp" in u), None),
            "has_text": False,
        })
    return sort_editions(out)


def sort_editions(es: list[dict]) -> list[dict]:
    return sorted(es, key=lambda e: (list(MAIN_SCHOOL.values()).index(_school_key(e)), e["date"]))


def new_edition(e: dict) -> dict:
    """LODに版の情報がない旧版（幼稚園・特別支援学校）を補う。"""
    slug, school, short = MAIN_SCHOOL[e["new"]["course"]]
    n = e["new"]
    return {"id": e["id"], "uri": "", "course": "-".join(e["id"].split("-")[:-1]) if e["id"].count("-") else e["id"],
            "school": school, "school_short": short, "name": n["name"], "date": n["date"], "start": n["start"],
            "group": group_of(int(n["date"][:4])), "gazette": n["gazette"], "urls": [], "erid_ids": [], "ndl": None, "has_text": False}


def _school_key(e: dict) -> tuple:
    return next(t for t in MAIN_SCHOOL.values() if t[1] == e["school"])


def load_items(paths: dict[str, Path]) -> dict[str, dict]:
    """code -> 細目。text は原文のままで、空白も変えない。"""
    raw = table(paths["LOD-COS-ITEMS"])
    subj = table(paths["LOD-COS-SUBJECT"])
    items: dict[str, dict] = {}
    for uri, v in raw.items():
        if "identifier" not in v:
            continue
        code = v["identifier"][0].value
        order = {}
        for b in v["order"]:
            n = raw["_:" + b.value]
            order[_local(n["source"][0].value)] = int(n["value"][0].value)
        subject = v["subject"][0].value if v["subject"] else None
        items[code] = {
            "code": code, "text": v["description"][0].value,
            "revisions": [o.value for o in v["courseOfStudyRevision"]], "order": order,
            "area": v["subjectArea"][0].value,
            "subject": ja(subj[subject]["name"]) if subject in subj else (unquote(_local(subject)) if subject else ""),
            "grades": sorted(o.value for o in v["grade"]), "note": v["note"][0].value if v["note"] else "",
            "number": "", "path": "", "parent": None, "commentary": [], "cites": [],
        }
    # 「各教科」と「各教科(小学部)」のように、見出しだけの区分が同じ3桁を共有する場合は1つに寄せる
    area_of: dict[str, str] = {}
    for i in items.values():
        area_of[i["code"][:3]] = min(area_of.get(i["code"][:3], i["area"]), i["area"])
    for i in items.values():
        i["area"] = area_of[i["code"][:3]]
    for s, p, o in triples(paths["LOD-COS-HIERARCHY"]):
        it, p = items.get(_local(s.value)), _local(p)
        if p == "hasPart":
            child = items.get(_local(o.value))
            if child and it:
                child["parent"] = it["code"]
        elif it and p == "sectionNumber":
            it["number"] = o.value
        elif it and p == "sectionNumberHierarchy":
            it["path"] = o.value
    for key, field in (("LOD-COS-COMMENTARY", "commentary"), ("LOD-COS-CITATIONS", "cites")):
        for s, _, o in triples(paths[key]):
            it = items.get(_local(s.value))
            if it:
                it[field].append(o.value if field == "commentary" else _local(o.value))
    return items


def load_areas(path: Path) -> dict[str, dict]:
    out = {}
    for uri, v in table(path).items():
        if "codePrefix" in v:
            name = ja(v["name"])
            out[uri] = {"name": name, "label": subject_label(uri, name), "dept": uri.removeprefix(COS).split("/")[0],
                        "order": int(v["order"][0].value) if v["order"] else 999}
    return out


def load_textbook_units(paths: dict[str, Path], known: set[str]) -> dict:
    """教科書LODの単元のうち、学習指導要領コードを持つもの。

    originalCosItem（編修趣意書に書かれた対応）を優先し、無いときだけ展開済みの cosItem を使う。
    """
    books = {}
    pubs = {}
    raw = table(paths["LOD-TB-BOOKS"])
    for uri, v in raw.items():
        if "publisherAbbreviation" in v:
            pubs[uri] = ja(v["name"])
    for uri, v in raw.items():
        if "textbookNumber" in v:
            pub = v["publisher"][0].value if v["publisher"] else ""
            books[uri] = [ja(v["name"]), pubs.get(pub, unquote(_local(pub))), v["authorizedYear"][0].value if v["authorizedYear"] else ""]
    raw = table(paths["LOD-TB-UNITS"])
    units = []
    for uri, v in raw.items():
        links = v["originalCosItem"] or v["cosItem"]
        codes = sorted({_local(o.value) for o in links} & known)
        if not codes:
            continue
        where = []
        for w in v["workExample"]:
            n = raw["_:" + w.value] if isinstance(w, BlankNode) else raw[w.value]
            for b in n["isPartOf"]:
                where.append((b.value, n["pagination"][0].value if n["pagination"] else ""))
        units.append({"id": _local(uri), "name": ja(v["name"]) or "（単元名なし）", "codes": codes, "where": where})
    return {"books": books, "units": units}
