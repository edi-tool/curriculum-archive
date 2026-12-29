// 言葉の移り変わり。全面改訂の版ごとに、言葉が何回出てくるかを数える。
import { ERAS } from "./labels.ts";
import type { Row } from "./match.ts";
import { normalize } from "./normalize.ts";

/** 1958年からの7つの版がすべてそろっている学校。 */
export const LONG_RUN = ["小", "中", "高"];
export const YEARS = ERAS.map(([k]) => k as string).reverse();
export interface EraCount { era: string; n: number; rate: number; chars: number }

export const showRate = (r: number) => (r === 0 ? "0" : r < 0.1 ? r.toFixed(2) : r.toFixed(1));
const times = (text: string, word: string) => { let n = 0; for (let i = text.indexOf(word); i >= 0; i = text.indexOf(word, i + word.length)) n++; return n; };
/** 入力を言葉に分ける。画面に出す形と、照合に使う形を持つ。 */
export function splitWords(q: string, max = 5): { word: string; norm: string }[] {
  const out = new Map<string, string>();
  for (const w of q.split(/[\s　、,，/／]+/)) { const n = normalize(w); if (n && !out.has(n)) out.set(n, w); }
  return [...out].slice(0, max).map(([norm, word]) => ({ word, norm }));
}
/** 版ごとの出現回数と、1万字あたりの回数。版によって全体の長さがちがうため、両方を出す。 */
export function countWord(rows: Row[], norm: string, schools: string[] = LONG_RUN): EraCount[] {
  const at = new Map(YEARS.map((y) => [y, { n: 0, chars: 0 }]));
  for (const r of rows) {
    if (!r.full || !schools.includes(r.short)) continue;
    const c = at.get(r.era);
    if (!c) continue;
    c.chars += r.norm.length; c.n += times(r.norm, norm);
  }
  return YEARS.map((era) => { const { n, chars } = at.get(era)!; return { era, n, chars, rate: chars ? (n / chars) * 10000 : 0 }; });
}
/** ある版で、その言葉が多く出てくる教科。 */
export function topSubjects(rows: Row[], norm: string, era: string, schools: string[] = LONG_RUN, limit = 5): { short: string; name: string; n: number }[] {
  const m = new Map<string, { short: string; name: string; n: number }>();
  for (const r of rows) {
    if (!r.full || r.era !== era || !schools.includes(r.short)) continue;
    const n = times(r.norm, norm);
    if (!n) continue;
    const k = r.short + r.subject[2], x = m.get(k);
    if (x) x.n += n; else m.set(k, { short: r.short, name: r.subject[2], n });
  }
  return [...m.values()].sort((a, b) => b.n - a.n).slice(0, limit);
}
