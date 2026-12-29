import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { cite, sourceOf } from "../src/lib/cite.ts";
import { countWord, splitWords, topSubjects, YEARS } from "../src/lib/count.ts";
import { csv } from "../src/lib/csv.ts";
import { chainEditions, trace, type MatchRow } from "../src/lib/history.ts";
import { kwic } from "../src/lib/kwic.ts";
import { inForce, shortPath } from "../src/lib/labels.ts";
import { diff, sides } from "../src/lib/diff.ts";
import { excluded, expand, groups, matchParas, matchRows, toParas, toRows, type CourseFile } from "../src/lib/match.ts";
import { normalize, normalizeWithMap, ranges } from "../src/lib/normalize.ts";
import { tableText } from "../src/lib/table.ts";
import { everydayWords, WORD_SETS } from "../src/lib/words.ts";
import type { Block, Commentary, Edition, Meta, Pair, Section } from "../src/lib/types.ts";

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
  // 速い版の正規化は、位置つきの版と同じ結果になる
  for (const r of rows) assert.equal(r.norm, normalizeWithMap(r.text).norm);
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
  assert.equal(books.length, 48);
  for (const b of books) {
    const secs = json<{ sections: { n: number; b: Block[] }[] }>(`../public/data/commentary/${b.id}.json`).sections;
    assert.deepEqual(secs.map((s) => s.n), b.sections.map((s) => s.n));
  }
});

test("言葉の移り変わりは、全面改訂の版だけを、出てきた回数で数える", () => {
  const file: CourseFile = { editions: ["x-1998-1998", "x-1998-2003"], subjects: [["a", "算数", "算数"]], rows: [["1", 0, [0, 1], "", "", "体験、体験を通して"], ["2", 0, [1], "", "", "体験"]] };
  const rows = toRows(file, "小", "1998"), c = countWord(rows, "体験").find((x) => x.era === "1998")!;
  assert.equal(c.n, 2);
  assert.equal(c.rate, (2 / 8) * 10000);
  assert.equal(countWord(rows, "体験", ["中"]).reduce((n, x) => n + x.n, 0), 0);
  assert.deepEqual(topSubjects(rows, "体験", "1998"), [{ short: "小", name: "算数", n: 2 }]);
  assert.deepEqual(splitWords("主体的、能率 主体的").map((w) => w.word), ["主体的", "能率"]);
  assert.equal(YEARS[0], "1958");
});
test("1つの項目を1958年からいままでたどれる", async () => {
  const editions = json<Edition[]>("../public/data/editions.json"), pairs = json<Pair[]>("../public/data/compare/index.json");
  const src = { sections: async (e: string, s: string) => json<{ sections: Section[] }>(`../public/data/text/${e}/${s}.json`).sections, rows: async (p: string, s: string) => json<{ rows: MatchRow[] }>(`../public/data/compare/${p}/${s}.json`).rows };
  const now = editions.find((e) => e.id === "elementary-2017-2017")!;
  const steps = await trace(editions, pairs, src, now, "825", "8250243241100000");
  assert.deepEqual(steps.map((s) => s.edition.date.slice(0, 4)), ["1958", "1968", "1977", "1989", "1998", "2008", "2017"]);
  assert.ok(steps.every((s) => s.section?.t.includes("面積の単位")));
  assert.deepEqual(await trace(editions, pairs, src, now, "825", "0000000000000000"), []);
  // 一部改正の版から始めたときは、その版も並びに入る
  const partial = editions.find((e) => e.id === "elementary-2008-2015")!;
  assert.ok(chainEditions(editions, partial).includes(partial) && !chainEditions(editions, now).includes(partial));
  // 本文のあるどの版からでも、起点の項目は必ず入る
  for (const e of editions.filter((x) => x.has_text)) {
    const slug = e.subjects[0]!.slug, first = (await src.sections(e.id, slug))[0]!, got = await trace(editions, pairs, src, e, slug, first.c);
    assert.equal(got.find((s) => s.edition.id === e.id)?.section?.c, first.c, e.id);
  }
});
test("引用の出典は、本文の出所に合わせる", () => {
  const eds = json<Edition[]>("../public/data/editions.json"), of = (id: string, code: string) => cite(" 文 ", eds.find((e) => e.id === id)!, "算数", code, "https://example.test/");
  assert.match(of("elementary-1958-1958", "sansu-1"), /^「文」.*1958年10月1日）\n出典: 国立教育政策研究所/);
  assert.match(of("elementary-1989-1989", "sansu-1"), /出典: 文部科学省「旧学習指導要領」/);
  assert.match(of("elementary-2017-2017", "8250000000000000"), /学習指導要領コード 8250000000000000）\n出典: .*LOD/);
});
test("場所の表示は章・節の番号を省き、表の書き出しは式を実行させない", () => {
  assert.equal(shortPath("第1章 / 第2章 / 第 3 節 算 数 / 第2 / 〔第2学年〕 / 1 / (1)"), "第2 › 〔第2学年〕 › 1");
  assert.equal(csv([["=1+1", 'a"b']]), `\uFEFF"'=1+1","a""b"\r\n`);
});

test("除く言葉と「または」で探せる", () => {
  assert.deepEqual(groups("分数|小数 -整数", true), [["分数", "小数"]]);
  assert.deepEqual(excluded("分数 －整数 -"), ["整数"]);
  const file: CourseFile = { editions: ["x"], subjects: [["a", "算数", "算数"]], rows: [["1", 0, [0], "5", "", "分数の計算"], ["2", 0, [0], "", "", "小数の計算"], ["3", 0, [0], "", "", "分数と整数"], ["4", 0, [0], "", "", "乗法の意味"]] };
  const rows = toRows(file, "小"), of = (q: string, exact = false) => matchRows(rows, q, exact).map((r) => r.code);
  assert.deepEqual(of("分数|小数"), ["1", "2", "3"]);
  assert.deepEqual(of("算数 分数 -整数"), ["1"]);
  assert.deepEqual(of("かけ算|小数"), ["2", "4"]);
  assert.deepEqual(of("かけ算|小数", true), ["2"]);
  assert.deepEqual(of("-整数"), []);
});
test("用例は、言葉を中央にして、うしろの文字の順に並ぶ", () => {
  const f = (text: string) => ({ text, head: "", where: "", path: "" });
  const ls = kwic([f("自然の体験を通して\n学ぶ体験学習"), f("体験する")], ["体験"], 3);
  assert.deepEqual(ls.map((l) => [l.left, l.key, l.right]), [["", "体験", "する"], ["自然の", "体験", "を通し"], [" 学ぶ", "体験", "学習"]].sort((a, b) => a[2]!.localeCompare(b[2]!, "ja")));
});
test("控えの書き出しに使う出典は、引用した文だけを除いたもの", () => {
  const text = "（1）「数」の意味\n出典: と書かれた文", rest = "（小学校学習指導要領 算数）\n出典: 文部科学省\nhttps://example.jp/";
  assert.equal(sourceOf({ text, cite: `「${text}」${rest}` }), rest);
});
test("年度から、その年に使われていた版が分かる", () => {
  const eds = json<Edition[]>("../public/data/editions.json");
  assert.equal(inForce(eds, "小", 2019)?.id, "elementary-2008-2008");
  assert.equal(inForce(eds, "小", 2020)?.id, "elementary-2017-2017");
  assert.equal(inForce(eds, "中", 1980)?.id, "lower-secondary-1969-1969");
  assert.equal(inForce(eds, "小", 1960), undefined);
  assert.equal(inForce(eds, "高", 1985), undefined);
});
test("言葉の移り変わりの例は、増えた言葉と減った言葉の組になっている", () => {
  const rows = json<Meta>("../public/data/meta.json").search.filter((s) => YEARS.includes(s.group) && ["小", "中", "高"].includes(s.short))
    .flatMap((s) => toRows(json<CourseFile>(`../public/data/search/${s.course}.json`), s.short, s.group));
  for (const set of WORD_SETS) {
    const rates = set.map((w) => countWord(rows, normalize(w)).map((x) => x.rate));
    assert.ok(rates.some((r) => r.at(-1)! > r[0]!) && rates.some((r) => r.at(-1)! < Math.max(...r) * 0.7), `${set}: ${JSON.stringify(rates)}`);
  }
});
// 書き出しの24字だけで結んでいたときに、別の分野・学年・箇所の解説が開いていた項目。
// 値は正しい箇所のPDFのページ。null は、決まり文句などで場所を確かめられず、結ばないもの
const MISLINKED: Record<string, number | null> = {
  "8210200000000000": null, "8310200000000000": null,
  "82H01D0000000000": 73, "82H01D0200000000": 77, "82H12D2220000000": 84, "82L01C0000000000": 17, "82L12C2220000000": 27,
  "83212A5300000000": 44, "8322203322000000": null, "8322205200000000": null, "8322205300000000": null, "8322205400000000": null, "8323235200000000": null,
  "83G12A3410000000": 108, "83G1233110000000": 58, "83G1233310000000": 99, "83G1233410000000": 116,
};
test("取り違えていた項目は、正しい箇所の解説に結ぶか、結ばない", () => {
  for (const [code, page] of Object.entries(MISLINKED)) {
    const edition = code[1] === "2" ? "elementary-2017-2017" : "lower-secondary-2017-2017";
    const item = json<{ sections: Section[] }>(`../public/data/text/${edition}/${code.slice(0, 3).toLowerCase()}.json`).sections.find((s) => s.c === code)!;
    const [book, n, i] = item.kc?.split(/\/|#b/) ?? [];
    const got = book ? json<{ sections: { n: number; b: Block[] }[] }>(`../public/data/commentary/${book}.json`).sections.find((s) => s.n === Number(n))!.b[Number(i)]![0] : null;
    assert.equal(got, page, code);
  }
});
test("高校の項目は、別の科目の解説に結ばない", () => {
  const books = json<Commentary[]>("../public/data/commentary/index.json").filter((b) => b.school === "高等学校");
  const bare = (t: string) => normalize(t.replace(/^第[\s\d０-９]+節?/, ""));
  let seen = 0;
  for (const b of books) for (const subject of b.subjects) {
    const items = json<{ sections: Section[] }>(`../public/data/text/${b.edition}/${subject}.json`).sections;
    const names = new Map(items.filter((s) => /第2款 \/ 第\d+$/.test(s.p ?? "")).map((s) => [s.p!, bare(s.t)]));
    for (const s of items) {
      const own = names.get(/^.*第2款 \/ 第\d+(?= \/|$)/.exec(s.p ?? "")?.[0] ?? "");
      if (!own || !s.kc?.startsWith(`${b.id}/`)) continue;
      const heads = b.sections.find((x) => x.n === Number(s.kc!.split(/\/|#/)[1]))!.h.map(bare).filter((h) => [...names.values()].includes(h));
      assert.ok(!heads.length || heads.includes(own), `${s.c} ${own} → ${heads}`);
      seen++;
    }
  }
  assert.ok(seen > 4000, `${seen}`);
});
