// 検索専用の正規化。pipeline/normalize.py と同じ規則（tests/normalize-cases.json で両方を検証）。
const OLD = "學數國會體圖畫實驗敎聲樂單總應廣變讀寫發當對經濟歷藝術聽兒邊點區觀權處圓";
const NEW = "学数国会体図画実験教声楽単総応広変読写発当対経済歴芸術聴児辺点区観権処円";
const MAP = new Map([...OLD].map((c, i) => [c, [...NEW][i]!]));
const DROPS = /[\s,，、.．。・･「」『』()[\]〔〕【】:;]/g;
const OLD_CHARS = new RegExp(`[${OLD}]`, "g");
const DROP = /[\s,，、.．。・･「」『』()[\]〔〕【】:;]/;

/** 正規化した文字列と、各文字が原文のどこから来たかの対応を返す。 */
export function normalizeWithMap(text: string): { norm: string; map: number[] } {
  let norm = "";
  const map: number[] = [];
  // 結合文字（濁点など）は直前の文字とまとめて正規化する
  for (const m of text.matchAll(/[\s\S][\u3099\u309A\uFF9E\uFF9F]?/gu)) {
    for (const ch of m[0].normalize("NFKC").toLowerCase()) {
      if (DROP.test(ch)) continue;
      const c = MAP.get(ch) ?? ch;
      norm += c;
      for (let k = 0; k < c.length; k++) map.push(m.index);
    }
  }
  return { norm, map };
}
/** 位置の対応が要らないときの速い版。本文全体の読み込みで使う。結果は normalizeWithMap と同じ（テストで検証）。 */
export const normalize = (text: string) => text.normalize("NFKC").toLowerCase().replace(DROPS, "").replace(OLD_CHARS, (c) => MAP.get(c)!);
export const terms = (q: string) => [...new Set(q.split(/[\s　]+/).map(normalize).filter(Boolean))];

/** 原文中で強調する範囲 [開始, 終了) を、重なりをまとめて返す。 */
export function ranges(text: string, ts: string[]): [number, number][] {
  const { norm, map } = normalizeWithMap(text);
  const out: [number, number][] = [];
  for (const t of ts) for (let i = norm.indexOf(t); i >= 0; i = norm.indexOf(t, i + t.length)) {
    const end = i + t.length < map.length ? map[i + t.length - 1]! + 1 : map[i + t.length - 1]! + 1;
    out.push([map[i]!, end]);
  }
  out.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const r of out) {
    const last = merged.at(-1);
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([...r]);
  }
  return merged;
}
