import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { diff, sides } from "../src/lib/diff.ts";
import { expand, matchParas, matchRows, toParas, toRows, type CourseFile } from "../src/lib/match.ts";
import { normalize, ranges } from "../src/lib/normalize.ts";
import { tableText } from "../src/lib/table.ts";
import { everydayWords } from "../src/lib/words.ts";
import type { Block, Commentary, Meta } from "../src/lib/types.ts";

const json = <T>(p: string) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8")) as T;

test("正規化はPython側と同じ結果になる", () => {
  for (const [a, b] of json<[string, string][]>("../../tests/normalize-cases.json")) assert.equal(normalize(a), b);
});
test("表を写すとき、となりのセルの数字がつながらない", () => {
  assert.equal(tableText([[{ text: "3" }, { text: "1" }]]), "3\t1");
  assert.equal(tableText([[{ text: "国語", r: 2 }, { text: "現代文\n" }, { text: "4" }], [{ text: "古典" }, { text: "2" }]]), "国語\t現代文\t4\n\t古典\t2");
  assert.equal(tableText([[{ text: "計", c: 2 }, { text: "9" }]]), "計\t\t9");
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

test("読点や空白のちがいには色を付けず、原文は変えない", () => {
  const a = "（1）数量や図形についての算数的活動を通して、基礎的な知識を身に付ける。", b = "(1) 数量や図形についての，\n基礎的・基本的な知識を身に付ける。";
  const [l, r] = sides(a, b);
  assert.equal(l.map((o) => o[1]).join(""), a);
  assert.equal(r.map((o) => o[1]).join(""), b);
  assert.ok(![...l, ...r].some((o) => o[0] !== "=" && /^[\s、，。]+$/.test(o[1])));
  assert.deepEqual(sides("計算、測定", "計算，　測定").flat().filter((o) => o[0] !== "="), []);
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
  const rows = meta.search.flatMap((s) => toRows(json<CourseFile>(`../public/data/search/${s.course}.json`), s.short, s.group));
  assert.equal(rows.length, meta.stats.sections);
  assert.equal(new Set(rows.filter((r) => !r.code.includes("-")).map((r) => r.code)).size, meta.stats.coded_sections);
  const t = performance.now();
  for (const [q, subject, short] of golden) {
    const hits = matchRows(rows, q);
    if (!subject) assert.equal(hits.length, 0, q);
    else assert.ok(hits.some((r) => r.subject[2] === subject && r.short === short), `「${q}」が ${short}・${subject} で見つからない（全${hits.length}件）`);
  }
  // ふだんの言葉でも、いまの版の項目が見つかる
  const now = rows.filter((r) => r.era === "2017");
  for (const w of everydayWords) assert.ok(matchRows(now, w).length, `「${w}」で何も見つからない`);
  for (const w of [...new Set(everydayWords.flatMap((x) => expand(x).flatMap((e) => e.slice(1))))]) assert.ok(now.some((r) => r.norm.includes(w)), `対応先の「${w}」が、いまの版にない`);
  assert.ok(matchRows(now, "かけ算 3年").some((r) => r.subject[2] === "算数" && r.norm.includes("乗法")));
  assert.equal(matchRows(now, "かけ算", true).filter((r) => !r.norm.includes("かけ算")).length, 0);
  // 旧版も見つかる
  assert.ok(matchRows(rows, "算数的活動").some((r) => r.era === "1998") && matchRows(rows, "格技").every((r) => r.era !== "2017"));
  assert.ok((performance.now() - t) / (golden.length + everydayWords.length) < 100, "1回の検索が100msを超える");
});
test("解説の検索は、見出しと教科名でも絞れる", () => {
  const book = { id: "sho-04", school: "小学校", name: "算数編", sections: [{ n: 1, h: ["第3章　各学年", "第1節　第１学年"] }] };
  const paras = toParas(book, [{ b: [[1, "h", 4, "2　内容"], [1, "t", 0, "加法の意味を理解する。"], [2, "x", 0, ""], [2, "q", 0, "ア　乗法"]] }]);
  assert.equal(paras.length, 3);
  assert.deepEqual(matchParas(paras, "算数 足し算").map((p) => p.at), [1]);
  assert.deepEqual(matchParas(paras, "かけ算").map((p) => p.at), [3]);
  assert.deepEqual(matchParas(paras, "国語 加法"), []);
  assert.equal(paras[1]!.heads, "第3章　各学年 › 第1節　第１学年 › 2　内容");
});
test("解説の節・段落の番号は、目次とデータで一致する", () => {
  const books = json<Commentary[]>("../public/data/commentary/index.json");
  assert.equal(books.length, 47);
  for (const b of books) {
    const secs = json<{ sections: { n: number; b: Block[] }[] }>(`../public/data/commentary/${b.id}.json`).sections;
    assert.deepEqual(secs.map((s) => s.n), b.sections.map((s) => s.n));
  }
});
