import hashlib
import json
from pathlib import Path

import jsonschema
import pytest

from pipeline import MANIFEST, SCHEMAS, align, catalog, fetch, lod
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
@pytest.mark.parametrize("name,schema", [("lod-sources.json", "lod-source"), ("rights-decisions.json", "rights-decision"), ("corrections.json", "correction")])
def test_manifest_matches_schema(name, schema):
    s = json.loads((SCHEMAS / f"{schema}.schema.json").read_text("utf-8"))
    for row in load(name):
        jsonschema.validate(row, s, format_checker=jsonschema.FormatChecker())


def test_every_lod_source_has_a_rights_decision_with_same_license():
    lic = {d["asset_id"]: d["license"] for d in load("rights-decisions.json")}
    assert {s["id"]: s["license"] for s in load("lod-sources.json")} == lic


def test_seed_is_complete_and_unique():
    rows = catalog.load_seed()
    assert len(rows) == 377 and len({r["record_id"] for r in rows}) == 377
    assert sum(r["type"] == "historical_catalog_item" for r in rows) == 159
    assert {r["publication"] for r in rows} == {"link_only", "pending_review"}  # 台帳側に本文公開の資料はない


def test_catalog_records_validate_and_keep_provenance():
    docs, _ = catalog.build([])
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
    assert {c["state"] for c in cells} == {"unsurveyed", "not_yet_published"}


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
