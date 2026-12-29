import { normalize } from "./normalize.ts";
import { officialWords } from "./words.ts";

export interface CourseFile { editions: string[]; subjects: [slug: string, label: string, name: string][]; rows: [code: string, subject: number, editions: number[], grade: string, path: string, text: string][] }
/** full は、一部改正の前の版（全面改訂の告示）に含まれる項目かどうか。ファイルの先頭の版が全面改訂。 */
export interface Row { code: string; subject: [string, string, string]; editions: string[]; grade: string; path: string; text: string; norm: string; tags: Set<string>; label: string; short: string; era: string; full: boolean }

export function toRows(f: CourseFile, short: string, era = ""): Row[] {
  const labels = f.subjects.map((s) => normalize(s[1]));
  return f.rows.map(([code, si, eds, grade, path, text]) => ({
    code, subject: f.subjects[si]!, editions: eds.map((n) => f.editions[n]!), grade, path, text, norm: normalize(text), label: labels[si]!, short, era, full: eds.includes(0),
    tags: new Set(grade ? grade.split("・").flatMap((g) => [`第${g}学年`, `${g}年`, `${g}年生`]) : []),
  }));
}
/** 解説の1段落。見出しは、そこから先の段落が何の説明かを示すのに使う。 */
export interface Para { book: string; school: string; name: string; sec: number; at: number; kind: string; heads: string; text: string; norm: string; label: string }
export function toParas(b: { id: string; school: string; name: string; sections: { n: number; h: string[] }[] }, sections: { b: [number, string, number, string, string?][] }[]): Para[] {
  const label = normalize(`${b.school}${b.school === "高等学校" ? "高校" : ""}${b.name}`);
  return sections.flatMap((s, i) => {
    let sub = "";
    return s.b.flatMap(([, kind, lv, text], at) => {
      if (kind === "x") return [];
      const heads = [...b.sections[i]!.h, sub].filter(Boolean).join(" › ");
      if (kind === "h" && lv >= 4) sub = text;
      return [{ book: b.id, school: b.school, name: b.name, sec: b.sections[i]!.n, at, kind, heads, text, norm: normalize(text), label }];
    });
  });
}
/** 解説の検索。本文に1語は必要で、残りの語は学校・教科・見出しにあってもよい。見出しで当たったものを先に出す。 */
export function matchParas(paras: Para[], q: string, exact = false): Para[] {
  const ts = groups(q, exact), typed = groups(q, true), not = excluded(q);
  if (!ts.length) return [];
  const heads = new Map<string, string>();
  const hits = paras.filter((p) => {
    let hit = false;
    if (not.some((w) => p.norm.includes(w))) return false;
    for (const [i, t] of ts.entries()) {
      if (t.some((w) => p.norm.includes(w))) { hit = true; continue; }
      if (typed[i]!.some((w) => p.label.includes(w))) continue;
      let h = heads.get(p.heads);
      if (h === undefined) heads.set(p.heads, h = normalize(p.heads));
      if (!typed[i]!.some((w) => h!.includes(w))) return false;
    }
    return hit;
  });
  return [...hits.filter((p) => p.kind === "h"), ...hits.filter((p) => p.kind !== "h")];
}
export const isCode = (q: string) => /^[78][0-9A-Za-z]{2,15}$/.test(q.trim());

const tokens = (q: string) => q.split(/[\s　]+/).filter(Boolean);
const isNot = (t: string) => /^[-－−]./.test(t);
/** 空白で区切った語ごとに、どれか1つが当たればよい言葉を並べる。「分数|小数」は「または」。「-」で始まる語は入れない。 */
export function groups(q: string, exact = false): string[][] {
  const out = new Map<string, string[]>();
  for (const t of tokens(q)) {
    if (isNot(t)) continue;
    const typed = t.split(/[|｜]/).map(normalize).filter(Boolean);
    if (typed.length) out.set(typed.join("|"), [...new Set([...typed, ...(exact ? [] : typed.flatMap((w) => officialWords(w).map(normalize)))])]);
  }
  return [...out.values()];
}
/** 「-」で始まる、除く言葉。 */
export const excluded = (q: string) => tokens(q).filter(isNot).map((t) => normalize(t.slice(1))).filter(Boolean);
/** 検索語ごとに、いっしょに探す言葉を並べる。入力された語が先。 */
export const expand = (q: string): string[][] => groups(q);

/** すべての語を満たす項目。本文に1語は必要で、残りの語は教科名や学年でもよい（「算数 分数」「割合 5年」）。 */
export function matchRows(rows: Row[], q: string, exact = false): Row[] {
  if (isCode(q)) { const c = q.trim(); return rows.filter((r) => r.code.startsWith(c)); }
  const ts = groups(q, exact), typed = groups(q, true), not = excluded(q);
  if (!ts.length) return [];
  return rows.filter((r) => {
    let hit = false;
    if (not.some((w) => r.norm.includes(w))) return false;
    for (const [i, t] of ts.entries()) {
      if (t.some((w) => r.norm.includes(w))) hit = true;
      else if (!typed[i]!.some((w) => r.label.includes(w) || r.tags.has(w))) return false;
    }
    return hit;
  });
}
