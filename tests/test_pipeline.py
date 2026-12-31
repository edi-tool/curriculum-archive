import hashlib
import json
import re
from pathlib import Path

import jsonschema
import pytest

from pipeline import MANIFEST, SCHEMAS, align, catalog, commentary, erid, fetch, historical, lod, release
from pipeline.audit import SENTINEL, audit
from pipeline.normalize import normalize
from pipeline.rights import Gate, RightsError

OK = {"decision_id": "RD-1", "asset_id": "A", "status": "approved", "text_allowed": True, "redistribution_allowed": True,
      "license": "CC-BY-4.0", "evidence_url": "https://example.org/"}


def load(name):
    return json.loads((MANIFEST / name).read_text("utf-8"))


# --- 権利ゲート
def test_unknown_asset_is_rejected():
    with pytest.raises(RightsError):
        Gate([]).require_text("A")


@pytest.mark.parametrize("change", [{"status": "pending"}, {"text_allowed": False}, {"text_allowed": "true"},
                                    {"redistribution_allowed": False}, {"license": ""}, {"evidence_url": ""}])
def test_incomplete_decision_is_rejected(change):
    with pytest.raises(RightsError):
        Gate([OK | change]).require_text("A")


def test_one_unapproved_asset_blocks_all():
    with pytest.raises(RightsError):
        Gate([OK]).require_text("A", "B")


def test_duplicate_decision_is_rejected():
    with pytest.raises(RightsError):
        Gate([OK, OK])


# --- 公開物の監査
@pytest.fixture
def site(tmp_path: Path) -> Path:
    (tmp_path / "data/text").mkdir(parents=True)
    (tmp_path / "data/catalog.json").write_text('[{"id":"X","url":"https://example.org/"}]', "utf-8")
    (tmp_path / "data/text/a.json").write_text('{"rights":["RD-1"]}', "utf-8")
    return tmp_path


def test_audit_accepts_clean_site(site):
    assert audit(site, Gate([OK])) == []


@pytest.mark.parametrize("name,body", [
    ("data/text/b.json", "{}"), ("data/text/b.json", '{"rights":["RD-9"]}'), ("page.html", SENTINEL), ("scan.pdf", "x"),
    ("log.txt", "ghp_" + "a" * 36), ("data/catalog.json", '[{"id":"X","url":"https://example.org/","text":"本文"}]')])
def test_audit_detects_leak(site, name, body):
    (site / name).write_text(body, "utf-8")
    assert audit(site, Gate([OK]))


def test_audit_fails_on_missing_data(tmp_path):
    assert audit(tmp_path, Gate([OK]))


# --- 台帳
@pytest.mark.parametrize("name,schema", [("lod-sources.json", "lod-source"), ("rights-decisions.json", "rights-decision"), ("corrections.json", "correction"), ("additional-sources.json", "additional-source")])
def test_manifest_matches_schema(name, schema):
    s = json.loads((SCHEMAS / f"{schema}.schema.json").read_text("utf-8"))
    for row in load(name):
        jsonschema.validate(row, s, format_checker=jsonschema.FormatChecker())


def test_every_lod_source_has_a_rights_decision_with_same_license():
    lic = {d["asset_id"]: d["license"] for d in load("rights-decisions.json")}
    lod_assets = {s["id"]: s["license"] for s in load("lod-sources.json")}
    assert lod_assets.items() <= lic.items()
    assert set(lic) - set(lod_assets) == {e["asset"] for e in historical.editions()} | {b["asset"] for b in commentary.books()}   # 使われない承認を残さない


# --- 旧版
@pytest.fixture(scope="module")
def old():
    return {e["id"]: historical.load(e["id"]) for e in historical.editions()}


def test_historical_ids_are_unique_and_never_look_like_codes(old):
    for d in old.values():
        ids = [s["c"] for sub in d["subjects"] for s in sub["sections"]]
        assert len(ids) == len(set(ids))
        assert not any(re.fullmatch(r"[0-9A-Za-z]{16}", c) for c in ids)
        assert all(lod.slug_of(s["c"]) == sub["slug"] for sub in d["subjects"] for s in sub["sections"])


def test_historical_text_has_no_markup_or_page_furniture(old):
    erid = {e["id"]: e["asset"] for e in historical.editions() if "erid" in e}
    source_urls = {r["record_id"]: r["source_url"] for r in catalog.load_seed()}
    gate = Gate.load()
    for d in old.values():
        if d["id"] in erid:
            assert d["asset"] == erid[d["id"]]
            assert d["source"].startswith("https://warp.ndl.go.jp/web/")
            assert d["source"].endswith("/" + source_urls[d["asset"]])
            assert gate.allows_text(d["asset"])
        else:
            assert d["source"].startswith("https://www.mext.go.jp/a_menu/shotou/")
        for sub in d["subjects"]:
            for s in sub["sections"]:
                assert s["t"] and not re.search(r"<[a-z/]|&[a-z]+;|お問合せ先|ページの先頭に戻る|登録：", s["t"]), s


def test_editions_of_1964_hold_only_the_notice(old):
    """1964年の3件は告示本文だけを持ち、併録された法令の抜粋や国研の修正情報を持たない。"""
    ids = {"kindergarten-1964-1964", "snes-blind-elementary-1964-1964", "snes-deaf-elementary-1964-1964"}
    assert ids <= set(old)
    for i in ids:
        texts = [s["t"] for sub in old[i]["subjects"] for s in sub["sections"]]
        assert not any(re.search(r"法律第\s*[0-9０-９]+号|文部省令第|（抄）|正誤|底本|官報", t) for t in texts)
    names = {i: [s["name"] for s in old[i]["subjects"]] for i in ids}
    assert names["kindergarten-1964-1964"] == ["総則", "内容", "指導および指導計画作成上の留意事項"]
    assert "律唱" in names["snes-deaf-elementary-1964-1964"] and "音楽" in names["snes-blind-elementary-1964-1964"]


def test_erid_items_are_not_joined(old):
    """字下げで区切られた項目を、1行につなげない。"""
    for e in historical.editions():
        if "erid" in e:
            ts = [s["t"] for sub in old[e["id"]]["subjects"] for s in sub["sections"] if "tb" not in s]
            assert not [t for t in ts if re.search(r"[。標容] [（(][0-9０-９ア-ン]+[）)]　", t)]


def test_erid_editions_of_1971_to_2007_hold_only_the_notice(old):
    """奥付、別の告示、移行措置の省令を持たず、1979年の特別支援の版は1989年の版と同じ区分にする。"""
    ids = {k for k in old if re.fullmatch(r"snes-.+-(1971|1972|1979)-\1", k)} | {"upper-secondary-1999-2007"}
    assert len(ids) == 13
    for i in ids:
        texts = [s["t"] for sub in old[i]["subjects"] for s in sub["sections"]]
        assert not any(re.search(r"初版発行|年[0-9０-９]+月[0-9０-９]+日発行|定価[0-9０-９　 ]|告示第154号|移行措置関係規定|（抄）", t) for t in texts)
    names = {i: [s["name"] for s in old[i]["subjects"]] for i in ids}
    for part in ("elementary-lower", "upper"):
        assert set(n for n in names[f"snes-{part}-1979-1979"] if n != "附則") == {s["name"] for s in old[f"snes-{part}-1989-1989"]["subjects"]}
    assert set(names["upper-secondary-1999-2007"]) == {s["name"] for s in old["upper-secondary-1999-2003-12"]["subjects"]}


def test_two_column_tables_become_items():
    cell = lambda x: {"x": x}
    assert erid.unfold_columns([("t", 0, [[cell("（１）　甲\nア　乙\nの続き"), cell("（２）　丙")]])]) == [
        ("p", 0, "（１）　甲"), ("p", 0, "ア　乙の続き"), ("p", 0, "（２）　丙")]
    table = [("t", 0, [[cell("教科"), cell("単位")]])]
    assert erid.unfold_columns(table) == table


def test_erid_import_stops_when_a_chapter_is_missing(tmp_path):
    (tmp_path / "00-index.htm").write_text('<a href="chap1.htm">1</a><a href="chap2.htm">2</a><a href="errata.html">x</a>', "utf-8")
    (tmp_path / "01-chap1.htm").write_text("<body>", "utf-8")
    with pytest.raises(ValueError, match="一致しません"):
        erid.chapter_files(tmp_path, "html")
    (tmp_path / "02-chap2.htm").write_text("<body>", "utf-8")
    assert list(erid.chapter_files(tmp_path, "html")) == ["chap1.htm", "chap2.htm"]


def test_table_cells_keep_line_breaks(old):
    """1つのセルに改行で並んだ値を、つなげて別の数にしない（2・2・4 を 224 にしない）。"""
    assert historical.cell_text("国語表現Ⅰ" + historical._BR + "\n   国語表現Ⅱ") == "国語表現Ⅰ\n国語表現Ⅱ"
    secs = next(s["sections"] for s in old["snes-upper-1999-1999"]["subjects"] if s["name"] == "総則")
    row = next(r for s in secs if "tb" in s for r in s["tb"] if r[0]["x"] == "国語")
    assert len(row[1]["x"].split("\n")) == len(row[2]["x"].split("\n")) == 6


def test_abridged_editions_are_marked(old):
    """原典に「図表・記号等を省略した概要版」とある版は、画面で断るための印を持つ。"""
    assert {k for k, d in old.items() if d["abridged"]} == {k for k in old if "-1989-" in k} - {"kindergarten-1989-1989"}


@pytest.mark.parametrize("eid,subject,grade,text", [
    ("elementary-1998-1998", "算数", "1", "ウ　数の大小及び順序を考えることによって、数の系列を作ったり、数直線の上に表したりすること。"),
    ("upper-secondary-1999-2003-12", "農業", None, "イ　環境保全"),
])
def test_historical_items_keep_text_and_grade(old, eid, subject, grade, text):
    secs = next(s["sections"] for s in old[eid]["subjects"] if s["name"] == subject)
    assert any(s["t"] == text or text in s["t"] for s in secs) and (grade is None or any(s["t"] == text and s.get("g") == grade for s in secs))


def test_import_refuses_other_pages():
    for key in ("cs/../../x", "https://erid.nier.go.jp/x", "new-cs/1384661"):
        with pytest.raises(ValueError):
            historical.page(key)


def test_grade_heading():
    assert historical.grade("〔第3学年及び第4学年〕") == "3・4"
    assert historical.grade("第1学年") == "1" and historical.grade("第1学年の目標") == ""


def test_version_pairs_cover_every_two_editions():
    """「くらべる」で好きな2つの年を選べるように、一部改正もふくめて総当たりにする。"""
    ids = [(a["id"], b["id"]) for a, b in release.version_pairs([{"id": i} for i in ("a", "b", "b2", "c")])]
    assert ids == [("a", "b"), ("a", "b2"), ("a", "c"), ("b", "b2"), ("b", "c"), ("b2", "c")]


def test_next_revision_index_holds_headings_only():
    """答申は見出し語とページ番号だけを持ち、本文を持たない。"""
    d = load("next-revision.json")
    items = [i for t in d["themes"] for i in t["items"]] + d["subjects"]
    assert all(set(i) == {"word", "page"} and len(i["word"]) <= 20 and 1 <= i["page"] <= d["pages"] for i in items)
    assert any(r["record_id"] == d["document"] and r["source_url"] == d["url"] for r in catalog.load_seed())


def test_known_publications_only_fill_unsurveyed_cells():
    items = catalog.known_publications()["items"]
    assert all(i["group"] in {g[0] for g in catalog.GROUPS} and set(i["schools"]) <= set(catalog.SCHOOLS) for i in items)
    assert "issued" in {c["state"] for c in catalog.coverage([], [], items)}


def test_kindergarten_guideline_continued_between_1964_and_1989():
    k = catalog.known_publications()
    cells = {(c["group"], c["school"], c["category"]): c for c in catalog.coverage([], [], k["items"], k["source"])}
    for g in ("1968", "1977"):
        assert cells[g, "幼", "指導要領"]["state"] == "continued"
    assert all(c["note"] and c["source"]["url"].startswith("https://") for c in cells.values() if c["state"] in ("issued", "continued"))


def test_additional_sources_do_not_repeat_the_seed():
    """収集台帳と重ならず、答申は発行年でなく対応する改訂の区分に入る。"""
    seed, added = {r["source_url"] for r in catalog.load_seed()}, catalog.additional()
    assert len({a["url"] for a in added}) == len(added) == len({a["id"] for a in added})
    assert not seed & {a["url"] for a in added}
    docs = catalog.build([])
    assert next(d for d in docs if d["id"] == "SRC-0097")["schools"] == ["小", "中", "特支"]


def test_revision_notes_have_official_sources():
    notes = catalog.revision_notes()
    assert {n["group"] for n in notes} == {g[0] for g in catalog.GROUPS} - {"2026"}
    assert all(n["source"]["url"].startswith("https://www.mext.go.jp/") and len(n["text"]) <= 80 for n in notes)


def test_code_tables_report_the_version_behind_the_text():
    latest = [t["version"] for t in load("code-tables.json")["tables"]]
    items = {v: {"order": {v: 1}} for v in latest if v != "82V12"} | {"a": {"order": {"82V10": 1, "82V11": 1}}}
    assert {t["school"] for t in catalog.code_tables(items)["tables"] if t["used"] != t["version"]} == {"小学校"}


def test_seed_is_complete_and_unique():
    rows = catalog.load_seed()
    assert len(rows) == 377 and len({r["record_id"] for r in rows}) == 377
    assert sum(r["type"] == "historical_catalog_item" for r in rows) == 159
    assert {r["publication"] for r in rows} == {"link_only", "pending_review"}  # 台帳側に本文公開の資料はない


def test_catalog_records_validate_and_keep_provenance():
    docs = catalog.build([])
    s = json.loads((SCHEMAS / "document.schema.json").read_text("utf-8"))
    for d in docs:
        jsonschema.validate(d, s)


@pytest.mark.parametrize("raw,title,want", [("小中", "学習指導要領 一般編", ["小", "中"]), ("高", "盲学校高等部学習指導要領", ["特支"]),
                                            ("全校種", "答申", ["幼", "小", "中", "高", "特支"]), ("旧特支", "x", ["特支"])])
def test_schools(raw, title, want):
    assert catalog.schools_of(raw, title) == want


def test_groups_cover_every_year_once():
    for y in range(1947, 2031):
        assert sum(g[2] <= y <= g[3] for g in catalog.GROUPS) == 1


def test_empty_cell_is_unsurveyed_not_missing():
    cells = catalog.coverage([], [])
    assert {c["state"] for c in cells if c["state"] != "text"} == {"unsurveyed", "not_yet_published"}
    assert {(c["group"], c["school"], c["category"]) for c in cells if c["state"] == "text"} == {("2017", s, "解説・指導書") for s in "幼小中高"}   # 解説の本文は台帳にある冊だけ


# --- 取得
@pytest.mark.parametrize("url", ["https://erid.nier.go.jp/files/COFS/s22ej/index.htm", "http://raw.githubusercontent.com/x", "https://raw.githubusercontent.com.example.org/x"])
def test_fetch_refuses_other_hosts(url):
    with pytest.raises(fetch.FetchError):
        fetch.check_url(url)


def test_fetch_rejects_changed_content():
    src = {"id": "x", "sha256": hashlib.sha256(b"a").hexdigest()}
    fetch.verify(src, b"a")
    with pytest.raises(fetch.FetchError):
        fetch.verify(src, b"b")


# --- 正規化・対応づけ
def test_normalize_cases():
    for a, b in json.loads((Path(__file__).parent / "normalize-cases.json").read_text("utf-8")):
        assert normalize(a) == b


def S(text, **kw):
    return {"c": text, "t": text, "d": 0, **kw}


def test_align_classifies_and_uses_each_item_once():
    old = [S("(1) 分数の意味と表し方について理解すること。"), S("(2) そろばんによる計算の仕方を知ること。"), S("ア　整数の性質について理解すること")]
    new = [S("(2) 分数の意味と表し方について理解すること。"), S("プログラミングを体験する。"), S("ア　整数の性質について理解を深めること")]
    rows = align.align(old, new)
    assert sorted(r[0] for r in rows if r[0] is not None) == [0, 1, 2]
    assert [r[1] for r in rows if r[1] is not None] == [0, 1, 2]
    kinds = {(r[0], r[1]): r[2] for r in rows}
    assert kinds[(0, 0)] == "same"      # 番号だけの違いは変更としない
    assert kinds[(1, None)] == "removed" and kinds[(None, 1)] == "added" and kinds[(2, 2)] == "similar"


def test_align_prefers_same_grade_for_identical_text():
    rows = align.align([S("A 数と計算", g="2")], [S("A 数と計算", g="1"), S("A 数と計算", g="2")])
    assert [0, 1, "same", 1.0] in rows


def test_align_empty_sides():
    assert align.align([], []) == []
    assert align.align([S("旧")], []) == [[0, None, "removed", 0]]


def test_slug_does_not_collide_on_case_insensitive_filesystems():
    assert lod.slug_of("84B0") == "84b" and lod.slug_of("84b0") == "84xb"


# --- 解説
@pytest.fixture(scope="module")
def books():
    return {b["id"]: (b, commentary.load(b["id"])["sections"]) for b in commentary.books()}


def test_commentary_manifest_matches_schema_and_files(books):
    schema = json.loads((SCHEMAS / "commentary.schema.json").read_text("utf-8"))
    for b, _ in books.values():
        jsonschema.validate(b, schema)
        assert b["first"] < b["last"]
    assert {p.stem for p in commentary.DATA.glob("*.json")} == set(books)


def test_commentary_stays_inside_the_body_pages(books):
    """前付け・付録・参考資料・協力者名簿のページを含まない。"""
    for b, secs in books.values():
        pages = [x[0] for s in secs for x in s["b"]]
        assert b["first"] <= min(pages) and max(pages) <= b["last"], b["id"]
        assert pages == sorted(pages), b["id"]
        text = "".join(x[3] for s in secs for x in s["b"])
        assert "著作権所有" not in text and "【出典】" not in text and "作成協力者" not in text, b["id"]


def test_commentary_blocks_are_well_formed(books):
    for b, secs in books.values():
        assert [s["n"] for s in secs] == list(range(1, len(secs) + 1))
        for s in secs:
            assert s["h"], (b["id"], s["n"])
            for page, kind, level, text in s["b"]:
                assert kind in commentary.KINDS and bool(text) == (kind != "x") and bool(level) == (kind == "h")
                assert not re.search(r"[\x00-\x1f\ufffd\ue000-\uf8ff㆒㆓叅㆕⽛⽜]", text), (b["id"], page, text[:40])


def test_commentary_links_by_text_not_by_page():
    book = {"subjects": ["x"]}
    secs = [{"n": 1, "h": ["第1学年"], "b": [[1, "q", 0, "ア　言葉には働きがあることに気付くこと。"]]},
            {"n": 2, "h": ["第2学年"], "b": [[9, "t", 0, "説明"], [9, "q", 0, "ア　言葉には働きがあることに気付くこと。"]]}]
    items = {"x": [{"c": "A", "t": "ア 言葉には，働きがあることに気付くこと。", "g": "2"}, {"c": "B", "t": "イ　解説にない文なので結ばないこと。"}, {"c": "C", "t": "２　内容"}]}
    assert commentary.link(book, secs, items) == {"A": (2, 1)}


def test_commentary_link_reads_the_whole_sentence_and_its_place():
    book = {"subjects": ["x"]}
    q = lambda *ts: [[1, "q", 0, t] for t in ts]
    secs = [{"n": 1, "h": ["1　地理的分野"], "b": q("（2）内容のＡについては，次のとおり取り扱うものとする。")},
            {"n": 2, "h": ["2　歴史的分野"], "b": q("ア　交通や通信の発達に着目して，地域の結び付きの変化を考えること。", "（1）独唱や合唱の表現　（2）様々な形態のアンサンブル")},
            {"n": 3, "h": ["指導計画の作成"], "b": q("（1）教材は，第２の各学年の目標及び内容に示す資質・能力を養うこと。")}]
    history = "第2章 / 〔歴史的分野〕 / 3"
    items = {"x": [{"c": "A", "t": "第２　各学年の目標及び内容"}, {"c": "B", "t": "ア　交通や通信の発達に着目して，地域の結び付きの変化を考えること。", "p": history},
                   {"c": "C", "t": "(2) 内容のＡについては，次のとおり取り扱うものとする。", "p": history},
                   {"c": "D", "t": "イ　交通や通信の発達に着目して，地域の結び付きの変化を資料から読み取り，その理由を年表にまとめること。", "p": history},
                   {"c": "E", "t": "(2) 様々な形態のアンサンブル"}]}
    assert commentary.link(book, secs, items) == {"B": (2, 0), "E": (2, 1)}


def test_commentary_download_rejects_other_hosts():
    with pytest.raises(ValueError):
        commentary.download({"id": "x", "url": "https://erid.nier.go.jp/files/x.pdf", "sha256": ""})


def test_unapproved_commentary_stops_the_build():
    with pytest.raises(RightsError):
        release.write_commentary(Gate([]), {})


def test_stacked_fraction_goes_back_into_the_sentence():
    row = lambda t, x0, y0: {"t": t, "x0": x0, "x1": x0 + 10 * len(t), "y0": y0, "y1": y0 + 10, "cx": [x0 + 10 * i for i in range(len(t))]}
    rows = [row("長さは　ｍである。", 100, 50), row("1", 131, 44), row("2", 131, 56), row("3", 300, 90)]
    out = commentary.fractions(rows)
    assert [r["t"] for r in out] == ["長さは1/2　ｍである。", "3"]   # 組にならない数字は動かさない


def test_kindergarten_commentary_is_complete():
    secs = commentary.load("yo-01")["sections"]
    kinds = {b[1] for s in secs for b in s["b"]}
    heads = [b[3] for s in secs for b in s["b"] if b[1] == "h"]
    assert kinds == {"t", "q", "h"}   # 図・表のない冊なので、省いた印は出ない
    assert heads[0] == "序章" and "３　幼稚園の役割" in heads   # 余白にはみ出した番号も落とさない
    assert not [b for s in secs for b in s["b"] if b[1] == "t" and b[3].count("（") > b[3].count("）") + 1]


def test_translations_are_links_only():
    items = json.loads((MANIFEST / "translations.json").read_text("utf-8"))["items"]
    assert len(items) == len({t["url"] for t in items}) == 40
    assert all(set(t) == {"edition", "subject", "title", "url", "found_at"} and t["url"].startswith("https://www.mext.go.jp/") for t in items)
