import { normalize, terms } from "./normalize.ts";

export interface CourseFile { editions: string[]; subjects: [slug: string, label: string, name: string][]; rows: [code: string, subject: number, editions: number[], grade: string, path: string, text: string][] }
export interface Row { code: string; subject: [string, string, string]; editions: string[]; grade: string; path: string; text: string; norm: string; tags: Set<string>; label: string; short: string }

export function toRows(f: CourseFile, short: string): Row[] {
  const labels = f.subjects.map((s) => normalize(s[1]));
  return f.rows.map(([code, si, eds, grade, path, text]) => ({
    code, subject: f.subjects[si]!, editions: eds.map((n) => f.editions[n]!), grade, path, text, norm: normalize(text), label: labels[si]!, short,
    tags: new Set(grade ? grade.split("・").flatMap((g) => [`第${g}学年`, `${g}年`, `${g}年生`]) : []),
  }));
}
export const isCode = (q: string) => /^[78][0-9A-Za-z]{2,15}$/.test(q.trim());

/** すべての語を満たす項目。本文に1語は必要で、残りの語は教科名や学年でもよい（「算数 分数」「割合 5年」）。 */
export function matchRows(rows: Row[], q: string): Row[] {
  if (isCode(q)) { const c = q.trim(); return rows.filter((r) => r.code.startsWith(c)); }
  const ts = terms(q);
  if (!ts.length) return [];
  return rows.filter((r) => {
    let hit = false;
    for (const t of ts) {
      if (r.norm.includes(t)) hit = true;
      else if (!r.label.includes(t) && !r.tags.has(t)) return false;
    }
    return hit;
  });
}
