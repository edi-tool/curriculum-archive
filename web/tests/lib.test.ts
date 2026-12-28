import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { diff } from "../src/lib/diff.ts";
import { matchRows, toRows, type CourseFile } from "../src/lib/match.ts";
import { normalize, ranges } from "../src/lib/normalize.ts";
import type { Meta } from "../src/lib/types.ts";

const json = <T>(p: string) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8")) as T;

test("正規化はPython側と同じ結果になる", () => {
  for (const [a, b] of json<[string, string][]>("../../tests/normalize-cases.json")) assert.equal(normalize(a), b);
});
test("強調範囲は原文の位置を指す", () => {
  const t = "見方・考え方を働かせ，見方を広げる";
  assert.deepEqual(ranges(t, ["見方考え方"]).map(([a, b]) => t.slice(a, b)), ["見方・考え方"]);
  assert.deepEqual(ranges("ｶﾞｲﾄﾞ", ["ガイ"]).map(([a, b]) => "ｶﾞｲﾄﾞ".slice(a, b)), ["ｶﾞｲ"]);
});
test("差分から旧版と新版を復元できる", () => {
  for (const [a, b] of [["分数の意味と表し方", "分数の意味や表し方について"], ["", "追加"], ["同じ", "同じ"], ["あいう", "かきく"]] as const) {
    const o = diff(a, b);
    assert.equal(o.filter((x) => x[0] !== "+").map((x) => x[1]).join(""), a);
    assert.equal(o.filter((x) => x[0] !== "-").map((x) => x[1]).join(""), b);
  }
});

// 検索の固定テスト: [検索語, 見つかるべき教科名, 学校種の略称]。教科名が空なら0件であるべき語
const golden: [string, string, string][] = [
  ["分数", "算数", "小"], ["分数 6年", "算数", "小"], ["算数 分数", "算数", "小"], ["割合", "算数", "小"], ["割合 5年", "算数", "小"], ["小数", "算数", "小"], ["九九", "算数", "小"],
  ["円周率", "算数", "小"], ["速さ", "算数", "小"], ["比例", "数学", "中"], ["方程式", "数学", "中"], ["因数分解", "数学", "中"], ["三平方の定理", "数学", "中"], ["微分", "数学", "高"], ["ベクトル", "数学", "高"],
  ["漢字", "国語", "小"], ["古典", "国語", "中"], ["敬語", "国語", "小"], ["ローマ字", "国語", "小"], ["論理的", "国語", "高"], ["江戸", "社会", "小"], ["縄文", "地理歴史", "高"], ["領土", "社会", "中"], ["憲法", "公民", "高"],
  ["植物", "理科", "小"], ["電流", "理科", "中"], ["天体", "理科", "中"], ["遺伝", "理科", "高"], ["水溶液", "理科", "小"], ["歌唱", "音楽", "小"], ["鑑賞", "美術", "中"], ["水泳", "体育", "小"], ["武道", "保健体育", "中"],
  ["調理", "技術・家庭", "中"], ["プログラミング", "総則", "小"], ["情報モラル", "総則", "中"], ["英語", "外国語", "中"], ["いじめ", "総則", "小"], ["道徳", "特別の教科道徳", "中"], ["学級活動", "特別活動", "小"], ["児童会", "特別活動", "小"],
  ["探究", "総合的な探究の時間", "高"], ["見方・考え方", "算数", "小"], ["見方考え方", "算数", "小"], ["主体的・対話的で深い学び", "総則", "小"], ["カリキュラム・マネジメント", "総則", "小"], ["自立活動", "総則", "特支"],
  ["數學", "数学", "高"], ["遊び", "総則", "幼"], ["825", "算数", "小"], ["8250000000000000", "算数", "小"], ["存在しない語句ｘｙｚ", "", ""], ["割合 九九 縄文", "", ""],
];
test(`検索の固定テスト ${golden.length}件`, () => {
  const meta = json<Meta>("../public/data/meta.json");
  const rows = meta.search.flatMap((s) => toRows(json<CourseFile>(`../public/data/search/${s.course}.json`), s.short));
  assert.equal(new Set(rows.map((r) => r.code)).size, meta.stats.sections);
  const t = performance.now();
  for (const [q, subject, short] of golden) {
    const hits = matchRows(rows, q);
    if (!subject) assert.equal(hits.length, 0, q);
    else assert.ok(hits.some((r) => r.subject[2] === subject && r.short === short), `「${q}」が ${short}・${subject} で見つからない（全${hits.length}件）`);
  }
  assert.ok((performance.now() - t) / golden.length < 100, "1回の検索が100msを超える");
});
